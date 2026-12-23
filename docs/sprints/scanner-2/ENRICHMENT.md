# Scanner 2.0, sprint A.1: wine profiles for a batch

A wine added through Bulk Scan gets its AI profile ("wine insight": style, grapes, alcohol, drinking window…) from a
small queue on the completion screen. It replaces the choice made in sprint A, where batch wines got no profile at
all until someone asked for one on the wine's page.

Costs: `ENTITLEMENTS-AND-COSTS.md` §11. No paid call was made in this sprint; everything below was tested against
programmed fakes.

## 1. What was there (read from the code)

**How a profile is made.** `POST /api/v1/cellar/:vintageId/insight` → `insights.generate` (`server/insights/service.ts`).
In this order:

1. The household's own stored profile. A current one is given back as it is: no model, no allowance.
2. The shared profile of this vintage in the person's language (`getShared`), if it still meets the bar
   (`reusableInsight`). It is copied into the household's row (`cache_result = 'hit'`): no model, no allowance.
3. Only then: the allowance is spent (`LIMITS.insights`, 40 an hour per person, a sliding window), and one research
   call is made (task `wine_insight`, web search required, at most 2 searches). A new profile whose search did not run
   is written once more without search.

**Identity.** A household's profile is one row per household and vintage (`vintage_insights`). A shared profile is one
row per vintage and language (`shared_wine_profiles`, `unique (vintage_id, language)`), and exists only for a canonical
catalogue wine of a canonical producer, researched with high confidence. A wine the household typed in itself has no
shared identity: its profile is never reused across households.

**Server-side dedupe.** For a shareable vintage a research claim (`claim_shared_profile_research`, migration
`20261116000039`) makes a second simultaneous request wait (up to 60 s) and take the first one's profile instead of
paying. For a household's own non-catalogue wine there is no claim: two simultaneous requests both pay, and the later
save wins. (Since migration 0087, 2026-12-23, every wine has a claim per household: one request pays, the others wait
for its answer and pay nothing.)

**What was missing.** A read that says "is there a profile, or can one be reused" without the risk of paying. `GET`
only reads the household's row (it never adopts a shared profile); `POST` reuses what it can but pays when it cannot.
Also: an older or unresearched profile makes `POST` pay again (`profileUpgrade`: "fill", "replace", "research"), which
a batch must never trigger.

**The single add** (`profileInBackground`, `features/cellar/hooks.ts`): GET, then POST when there is no profile, then
a price lookup (`/value`). Fire-and-forget: a failure is silent and the wine page's button remains. Unchanged.

**Background infrastructure.** There is none that could do this work. Vercel runs one cron (`/api/cron/drink-reminders`,
once a day); pg_cron runs four purge jobs (SQL only). There is no queue, no worker and no table of work to do. A
server-side drain would need: a new table of pending vintages with its migration and RLS, a new cron route with the
service role, per-household allowance and budget handling without a person's session, a language to write in without
a request, and a schedule far tighter than daily for the profiles to arrive while the person still looks. That is a
new subsystem for what a browser already open can do; it was not built. See §7 for when it would be worth it.

**Who reads profiles, and what a wine without one lacks.**

| Reader                           | Reads                                    | Without a profile                                             |
| -------------------------------- | ---------------------------------------- | ------------------------------------------------------------- |
| Wine page, "added" card          | `GET …/insight`                          | "Tell me about this wine" button; nothing waits               |
| Cellar, home, Tonight, sommelier | `insights.windows()` → `aiWindow`        | the drinking window comes from the style table instead        |
| Stats                            | `windows()`, `listValues`, valuations    | table window; no AI value (own values and prices still count) |
| Taste profile, Koopcheck         | `taste.listInsights` → grapes, structure | the tasting counts; grapes only if curated, no structure      |
| Drink reminders (cron)           | `listWindows`                            | reminded by the table window                                  |

Every reader treats "no row" as "not known" and goes on; none waits for a profile. What is lost is quality: the AI
window, grapes, structure and food pairings for that wine.

## 2. What was built

| Piece                                                        | What it is                                                                                |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `insights.reuse` + `PATCH /api/v1/cellar/:vintageId/insight` | The free check: own profile, else the shared one (kept for the household). Never pays.    |
| `features/scan/enrichment.ts`                                | The queue's rules, plain TypeScript (`BatchEnrichment`, `AUTO_ENRICH_MAX`).               |
| `features/scan/enrichment-store.ts`                          | The queue on the device (`localStorage`): ids and states only; `clearEnrichment()`.       |
| `features/scan/use-enrichment.ts`                            | `useBatchEnrichment({ scope, added })`: endpoints, store, tab lock, query cache.          |
| `features/scan/bulk-profiles.tsx`                            | `<BulkProfiles scope items />` for the completion screen; `BulkProfilesView` is the view. |
| `features/insights/hooks.ts`                                 | `reuseInsight`, `generateInsight`, `insightPendingKey` (additive).                        |

No new paid path and no new AI task: the paid call is the wine page's own `POST`. No migration.

`PATCH` on the existing route, rather than a parameter on `POST`, on purpose: a new client talking to an older server
during a rollout gets 405 (the framework's answer for a method a route does not export; not tested here; the wine is marked "didn't work" and never paid for) instead of an unintended paid call.

## 3. The queue

One entry per vintage the batch really added (a photo that is `done` with the server's answer for its add). Two
photos of one wine, merged photos and a wine added twice are one entry; skipped, failed and merged photos and wishes
never get in. The queue cannot exist before the bottles do.

| State       | Meaning                                                                                        |
| ----------- | ---------------------------------------------------------------------------------------------- |
| `available` | A profile exists: it was there, was reused for free, or was just written.                      |
| `pending`   | None yet; waiting for its free check or its turn.                                              |
| `working`   | Being written now (the one paid call in flight). Kept on the device as `pending`.              |
| `failed`    | Not written, with a reason: `limit`, `unavailable`, `offline`, `error`. Not retried by itself. |
| `skipped`   | The person said "not now", or stopped the queue before its turn.                               |

A run has two phases:

1. **Free checks** for every wine without a profile, also failed and skipped ones (a profile written meanwhile on the
   wine's page, or by an answer that got lost, is found).
2. **Paid calls**, one at a time with a pause of 0.8 s, only for a wine whose free check in this visit said "nothing
   to reuse" and for which no paid call was made since. A wine whose paid call ended without a clear answer is
   checked for free again before it can be paid for again.

It stops by itself:

| Reason        | When                                                    | Then                                                                                           |
| ------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `limit`       | 429 from the paid call: the hourly allowance is used up | that wine failed, the rest waits unpaid; only "Try again" goes on                              |
| `unavailable` | two paid calls in a row unanswered (503)                | the rest waits; only "Try again" goes on                                                       |
| `offline`     | a request did not reach the server                      | nothing failed; goes on when the browser is online again, under the policy it was running with |
| `ai-off`      | no AI configured, or the database step not taken        | one calm line, no actions                                                                      |

**The platform budget cannot be told apart from the AI being away**: the server answers both with the same 503. That
is why the reason is called `unavailable`, not `budget`, and why two in a row stop the queue: a refused call costs no
money but does spend an allowance unit. Telling them apart needs a change to the error contract (`server/http`,
`lib/known-messages`), which is outside this work.

## 4. Start policy: the owner's decision

`AUTO_ENRICH_MAX` in `features/scan/enrichment.ts`, one number, **proposed 5**:

- After a batch, the free checks always run by themselves.
- If at most 5 profiles are then missing, they are written without asking.
- If more are missing, nothing is paid for until one tap on "Write N profiles", under a line that says these are AI
  requests counted toward the hourly limit. "Not now" leaves them for later.
- The 5 bounds the unasked paid calls of one batch, also across reloads and wines that join later.

`0` = always ask. `20` = never ask (as a single add). Estimated unasked cost per batch: at most about USD 0.11 at 5,
about USD 0.45 at 20 (`ENTITLEMENTS-AND-COSTS.md` §11).

Other decisions taken here, each easy to reverse:

- **No price lookup for batch wines.** A single add also looks up the value (up to 4 web searches, the dearest call
  in the app). The batch queue writes profiles only; the wine page offers the lookup.
- **After a reload, paid work the person had asked for does not resume by itself** (as a restored batch never reads
  by itself); within the threshold it does. One tap goes on.
- **A new batch replaces the list.** Wines of the previous batch that were still waiting are no longer shown; their
  page offers the profile.

## 5. Durability and paying once

- The queue lives outside the screen for as long as the app is open: going to the cellar does not stop it, and the
  wine's own page says "writing…" meanwhile (`insightPendingKey`, always taken down again).
- Its state is kept in `localStorage` under `cellr-enrich:v1:<userId>:<householdId>`: vintage ids, states, the
  "not now", the stop reason and the count of unasked calls. No names, no photos, no profile text. Deleted after
  7 days untouched, and by `clearEnrichment()` on sign-out.
- **The server is the source of truth.** After a reload every wine is checked for free before anything else, so a
  profile whose answer was lost is found, not bought again.
- **Two tabs of one browser**: a Web Lock per scope lets one tab work; the other says "being written in another tab"
  and takes the states over through the `storage` event. Without Web Locks both may run; the next point applies.
- **Two devices (or two tabs without locks) at the same moment**: for a catalogue wine the server's research claim
  makes the second wait and reuse. For a wine the household added itself both requests can pay, once each, in the
  window between one device's free check and the other's save (seconds). Closing that needs a per-household claim in
  the database (a migration, §7).
- A request that is already on its way cannot be called back by "Stop": it may have been paid for, so its answer is
  kept.

## 6. Wiring (for the lead)

```tsx
// bulk-complete.tsx, e.g. between the destinations list and the buttons
<BulkProfiles scope={scope} items={items} />
```

`scope` is the batch's own scope string (`<userId>:<householdId>`, as `useBulkSession` gets it); `items` the batch's
`QueueItem`s as `BulkComplete` already has them. The section draws nothing when the batch added no wine.

```ts
// features/account/hooks.ts, in forgetDeviceBatches, next to deleteAllSessions
import("@/features/scan/enrichment-store").then((store) => store.clearEnrichment());
```

Also for the lead: the architecture inventory gains `PATCH` on the insight route and an import from `features/scan/`
to `features/insights/`; `docs/SCANNING.md` (last paragraph of the batch section) and `REPORT.md` §13.5 still say batch
wines get no profile.

## 7. Limits, and what is not verified

- **Client-driven.** Profiles are written while the app is open. Close the tab mid-queue and the rest waits until the
  completion screen is opened again (the batch and the queue are kept for 7 days) or the wine's page is used. A wine
  can therefore stay without a profile if the person never returns to either. A server-side drain (a `pending`
  table, a cron route, a migration) would close this and the two-device case; it is the right next step only if
  usage shows wines being left behind.
- `useAddBottles({ profile: false })` in the scanner stays as it is: the queue, not the add, writes the profiles.
- An older profile that `POST` would upgrade is shown as `available` and left alone by a batch.
- **Verified by unit tests (run)**: the queue's rules, the store, the mapping of server answers, the section in each
  state in both languages, `insights.reuse` (no model, no spend, no claim), and that the wine page, drinking window
  and taste profile take a wine without a profile as an ordinary wine.
- **Not verified**: the hook itself in a browser (effects, the `online` and `storage` events, the Web Lock), the
  section inside the real completion screen, light and dark by eye, the `PATCH` route through HTTP (its origin check
  and auth are the shared `authed` wrapper's), end-to-end. No real model call was made, so every cost is an estimate.
