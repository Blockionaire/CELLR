# Automatic wine profile after an add (A5)

The AI wine profile can be written by itself after a wine is added, instead of only after a tap. It sits behind one
server switch, **`CELLR_AUTO_PROFILE`**. It is off unless the value is exactly `on`, and `CELLR_FEATURES=all` never
turns it on. It stays off until the owner decides, with the cost below in hand.

Code: `apps/web/src/server/insights/auto-profile.ts`, `server/cellar/arrivals.ts`, the `automatic` mode of
`insights.generate`, and `after()` in `app/api/v1/bottles/route.ts`. Tests: `server/insights/auto-profile.test.ts`.

## What it does

When POST `/api/v1/bottles` has answered, `after()` runs `profileAfterAdd`:

1. **Switch off**: nothing is read. The add behaves exactly as before.
2. **Replay**: a retry of the same add (same idempotency key) starts nothing.
3. **First bottles only**: the wine's only bottles in the household (in any state, drunk ones included) are the
   bottles of this add. Otherwise nothing starts. This covers a second photo of the same wine in a Bulk Scan, a bottle
   more of a wine already in the cellar, a wine drunk years ago and bought again, and every wine a Wijnkelder import
   brought in. The import uses its own route (`import_wijnkelder_once`) and never calls POST `/bottles`, so imported
   wines never start a profile, then or later. As a result, each wine is tried at most once, ever.
4. **Free first**: the household's own profile, or the shared profile of the same vintage in the person's language
   (`insights.reuse`). Neither costs anything.
5. **Its turn**: wines that came in together get start times 45 s apart, in the order they came in. A wine whose turn
   is more than 180 s away is not started (see "Bulk Scan" below).
6. **Paid, the way a tap pays**: `insights.generate(id, { automatic: true })`. This uses the same consent check, the
   household claim (migration 0087: one request per wine pays), the hourly profile limit (`insights`, 40 an hour per
   person) and the budget hold with the person's share. No limit is new and none is changed. The automatic mode adds
   two rules:
   - it never touches a wine that already has any profile (a tap may still rewrite an older one);
   - it never waits for a claim another request holds, for this household or as the shared research. It stops, and the
     request holding the claim makes the profile.
7. **Quiet**: whatever stops it ends quietly. That covers no consent, the hourly limit, the budget or the person's
   share, the AI failing, and our own error. The result is no profile and the existing button. The log line is
   `auto_profile_stopped` with an error code only: no wine, person or message.

The add never waits for this and never fails because of it. With the switch off, the route only gained
`maxDuration = 300`, which is a ceiling, not a cost.

## Bulk Scan: calm, one after another

There is no queue table. Every add reads the household's arrivals of the last ten minutes: the wines whose first
bottle came in then. From those it computes the same start times: in arrival order, never before the wine came in,
and at least 45 s after the previous one. Each add waits for its own start time, so the paid calls start about 45 s
apart. That is about the length of one researched profile.

The route may run 300 s, so a wine whose turn is more than 180 s away is not started. In a Bulk Scan saved at once,
that means **the first 5 new wines get a profile by themselves**, one after another. The rest keep the button, and
the web's existing "write the rest" offer. The web's own Bulk Scan queue already stops at 5 (`AUTO_ENRICH_MAX`).

Known edges (register risk R-INS-2):

- two adds whose windows see different arrivals can start two profiles close together;
- a wine that needed no paid call still holds its slot;
- two phones adding the same new wine at the very same moment can both see two bottles and start none.

In every case the claim still lets only one request pay per wine.

## What it costs

Prices are from `server/ai/pricing.ts` (gpt-6-luna, the default chat and advice model, `openai-2026-10-25`): input
$0.125 per million tokens (cache-write rate, errs high), output $0.50 per million, web search $10 per 1,000 calls
plus 8,000 input tokens per search added on top (errs high).

A profile is one research call: `webSearch`, at most 2 searches, `maxOutputTokens` 1,200 plus 2,000 tokens of room
for reasoning (search needs reasoning effort "low").

| Item                         | Assumption                                                       | Cost                                                      |
| ---------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------- |
| 2 searches                   | $0.010 each + 8,000 tokens × $0.125/M                            | $0.022                                                    |
| Input                        | ~2,000 prompt tokens + ~8,000 per search in the prompt ≈ 18,000  | $0.0023                                                   |
| Output                       | 1,200 answer + up to 2,000 reasoning                             | ≤ $0.0016                                                 |
| **Researched profile**       |                                                                  | **≈ $0.026** (held up front: $0.032, the estimate × 1.25) |
| Fallback without search      | only when research failed for a new wine: ~2,000 in, ≤ 1,200 out | + ≈ $0.001                                                |
| Shared or own profile reused | no model call                                                    | $0                                                        |

So **per added wine: at most about $0.03**, and $0 when another household already researched it (shared profile).
A second bottle, a second photo or a replay of the same wine costs nothing more: it is never tried again.

**Per 100-bottle Wijnkelder import: $0.** Imports never trigger it.

**Per 100 bottles added by scanning or by hand**, with N different wines new to the household: at most
N × $0.03. That is $3.00 if all 100 are different new wines and none is shared, and less for every shared or repeated
wine. In practice it is lower still:

- a Bulk Scan saved at once starts at most 5 (≈ $0.15);
- wines added one by one start one each.

Function time: an add with the switch on keeps its function running while it waits (up to 180 s, idle) and while the
call runs. That is billed as function duration on the host, not as AI money. It is not in the figures above.

## How the per-person limits hold it

They are all live, and the automatic profile takes exactly the paid path a tap takes:

- **Hourly**: `insights`, 40 profiles an hour per person, counts every automatic call. So at most 40 × $0.032
  ≈ **$1.30 an hour** held, worst case, for one person adding 40 new, unshared wines in an hour.
- **Money share**: every call is held first against the platform daily and monthly budget and the person's share
  (`AI_BUDGET_PERSON_DAILY_USD` / `_MONTHLY_USD`; a profile may use 0.8 of the share, labels the full share). When the
  share is used up, the call is not sent, nothing is shown, and the button stays.
- **Once per wine**: the claim and the "first bottles" rule.

**Decision for the owner.** The web app already asks for a profile by itself after a single add, and for up to 5
wines after a Bulk Scan (`features/cellar/hooks.ts`, `features/scan/enrichment.ts`), without any switch. With
`CELLR_AUTO_PROFILE` on, the claim makes the two one paid call per wine. The owner decides whether that web behaviour
should also follow this switch. This PR does not change it.
