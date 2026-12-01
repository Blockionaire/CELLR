# Sommelier V1+ — production readiness review

2026-11-29. Agent D (production readiness), read-only. Code reviewed: branch `sim/p7-on-p6` (P3–P7 combined, P7 merged
onto P6 at `997be30`). Paths below are repository paths on that branch; line numbers are of that commit. Nothing was
changed, deployed or switched on, and no model call was made. This review sits beside
[`P8_ACCEPTANCE_MATRIX.md`](P8_ACCEPTANCE_MATRIX.md): it does not replace any of its gates, and it makes no quality
claim.

**Verdict.** No P0. Two P1 findings, neither in the parts' logic: the owner cannot yet see per part, in production,
whether a part misbehaves (P1-1), and the production configuration has not been checked (P1-2). Both have a
workaround that needs no code (§6, §7). The flag handling, household isolation, stored-answer compatibility and
rollback hold as designed, with the caveat that every activation and every rollback takes a redeploy (P2-4).

## 1. Findings

### P0

None.

### P1

**P1-1. No per-part telemetry in production.** What happened to an answer is on the answer, and nowhere else:

- Every model call is recorded as task `sommelier_chat`, a menu included (`apps/web/src/server/sommelier/service.ts:502-531`).
  The only trace of a menu in `ai_usage` is its larger allowance (`service.ts:521`: 900 tokens, a menu up to 1,460 via
  `menuMaxOutputTokens`, `packages/domain/src/sommelier-menu.ts:232-233`). Gate (d), a menu costs at most 1.5 × an
  ordinary question, cannot be read from the admin dashboard.
- The check's outcome (`kept` / `trimmed` / `replaced` with its codes) is put only on the answer
  (`service.ts:641`; codes only, `packages/domain/src/sommelier-check.ts:124-135`). It is stored only for the general
  chat with a `questionId`. Tonight is never kept (`apps/web/src/server/sommelier/conversation.ts:38-39`), and kept
  conversations are deleted 7 days after their last use (migration 0046, header).
- The check never fails a call. `checkSommelierAnswer` rejects only an empty text
  (`packages/domain/src/sommelier.ts:333`), and usage is recorded as `ok` before any check runs (`service.ts:524-531`).
- The fallback writes no log and no usage row. It spends only the engine rate-limit bucket
  (`apps/web/src/server/sommelier/parts/fallback.ts:156-193`, `apps/web/src/server/services.ts:192`).
- Nothing logs which parts a deployment has on. Only unknown names are logged (`apps/web/src/server/env.ts:188-196`).
- The health probe `ai.sommelier_chat` (`apps/web/src/server/health/catalogue.ts:41`) sees the model step only:
  errors, timeouts and invalid output. It does not see trimmed or replaced words, fallback use or menu cost.
- Thumbs (`sommelier_feedback`) have no part dimension, and `question_kind` has no menu
  (`packages/domain/src/sommelier-conversation.ts:22-29`).

**Status (2026-11-29): addressed in a separate pull request** (branch `claude/sommelier-v1plus-monitoring`, to be
opened after #141): one `sommelier_answer` line per answer while a part is on, codes, counts and timings only; nothing
with no part on. What to watch per part: `MONITORING.md`. Until it is merged, the workaround below applies.

_Impact:_ the stop criteria in §4 cannot be read from a dashboard. _Workaround, no code:_ the count-only queries in
§6, run weekly by the owner. _Recommended follow-up, before the `menu` phase:_ a small pull request with one structured
log line per answer. It would carry the parts on, the check and serving-check outcome with codes, the number of menu
courses, whether the fallback answered, and the reason. It would carry no text, dish or wine. That pull request updates
the register. Do not add a new `ai_usage` task for menus: a task missing from `BUDGET_MODES` is closed by default
(`apps/web/src/server/ai/budget.ts:22-28`), so the menu would silently lose its model.

**P1-2. Production and Preview configuration not verified.** The Vercel connector in this session answered 403 for
the team scope that holds the project. No project or environment variable could be listed (§7). The gates "`CELLR_SOMMELIER` unset on
Production" and "`CELLR_FEATURES` names no sommelier switch" (`RELEASE_PLAN.md`, R-02, P8 matrix §2) stay **open**.
The owner runs the read-only check in §7 before any merge that brings P6/P7 to `main`, and again before each phase.

### P2

**P2-1. Preview is not isolated from production.** Previews share Production's database by default
(`docs/SETUP.md:224`). The documented Supabase and model variables are set for Production and Preview
(`docs/SETUP.md:175-177`, `:350-357`). Vercel Authentication is off on Preview, and access is controlled only by the
sign-up allow-list (`docs/SETUP.md:183-184`). Preview URLs also appear on the pull requests of this public repository.
So a Preview with `check` or `menu` on:

- serves any allow-listed beta user who opens that URL;
- makes paid calls against the shared platform budget;
- keeps its answers in that person's production conversation.

Those kept answers then open on Production with the part off. That is harmless, and it is a free rollback test (§5),
but it is production data. _Mitigation:_ scope the variable to one Git branch (§3), not to "all Preview branches".

**P2-2. The sommelier's platform budget fails open** (raised to a release condition in §8.2). `sommelier_chat` is an `open` task (`budget.ts:27`). If
`AI_BUDGET_DAILY_USD` and `AI_BUDGET_MONTHLY_USD` (`env.ts:123-139`) are not set in Production, `menu`'s larger
allowance is bounded only by the per-person limit of 60 questions an hour
(`apps/web/src/server/ratelimit/service.ts:17`). _Mitigation:_ before the `menu` phase, the owner confirms that both
names exist for Production. Names only.

**P2-3. Worst-case latency is close to the function limit.** The provider makes up to two attempts, a repair after
invalid output (`apps/web/src/server/ai/openai.ts:221-293`). Each attempt has its own 30-second timeout
(`openai.ts:238`, `service.ts:522`), and the route's limit is 60 seconds (`apps/web/src/app/api/v1/sommelier/route.ts:5`).
With `fallback` on, up to 2 more seconds follow (`fallback.ts:58`), plus its reads. A function stopped at the limit
gives the person an error, not the plain answer. This path exists in V1 already. A menu's longer answer makes long
attempts somewhat more likely. "At most one model call" holds per question in the service
(`apps/web/src/server/sommelier/service-v1plus.test.ts:323`). The repair can still double one call's cost, which the P8
cost criterion already counts (`P8_MEASUREMENT_PLAN.md` §6). _Watch:_ function timeouts on the sommelier route.

**P2-4. "Removing a part is enough" is true, but not instant.** The parts are read per request
(`services.ts:177-178`). On Vercel, though, a deployment sees an environment change only after a redeploy
(`docs/SETUP.md:353`). Activation and rollback are therefore one deployment each. §5 gives the faster path, an instant
rollback to the deployment before activation, and the time to measure in phase 0.

### P3

- `CELLR_SOMMELIER` is missing from the environment table in `docs/SETUP.md`. It is described only in the sprint docs
  and the register (`apps/web/src/server/system/registry.ts:548-551`). Add a row when the integration pull request
  lands: server only, off when unset, never under `all`.
- An unknown name is logged with its first 40 characters (`env.ts:193`, `packages/domain/src/sommelier-parts.ts:50`).
  A secret pasted into the wrong variable would be partly logged. This is unlikely and is noted for completeness.
- The fallback's engine work is not cancelled at its 2-second deadline (`fallback.ts:179-189`). The engines read the
  profiles of the whole cellar, 100 at a time (`apps/web/src/server/sommelier/intelligence.ts:252-256`,
  `apps/web/src/server/taste/repository.ts:74-80`): about 30 sequential reads at 3,000 wines. The plain answer is then
  given, which is safe, but the reads continue after it. The latency numbers in `V1PLUS_REPORT.md` §3 used in-memory
  reads, so they do not show this.
- No test pins a worst-case answer with every part under the database's 64 KB limit (migration 0046, `answer` check).
  The failure is soft: the answer is shown but not kept, and logged with its error code only
  (`apps/web/src/server/privileged/sommelier-conversations.ts:31-35`). A retry with the same question id then asks the
  model again.
- Traffic is a private beta. One week may hold too few answers to read a share. §4 says what to do then.

## 2. What was verified, with evidence

### Security and privacy

| Point                                     | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Evidence                                                                                                                                                                                              |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Household isolation of the parts' reads   | The cellar, the storage and the racks are read as the person (row-level security). `annotate`'s profiles are filtered by the active household and row-level security, and asked only for wines of the cellar just read. `fallback` builds its own engines on the same reads, with `offers: null` and `buying: false`.                                                                                                                                                                                         | `services.ts:177-206`; `taste/repository.ts:71-89`; `service.ts:159-167`                                                                                                                              |
| Stored conversations                      | Only the service role writes, through `sommelier_record_exchange`, for the verified user. The database checks membership first. People may only select and delete. A question id from another person collides on the primary key and is not kept; nothing leaks. Reads go through row-level security and are narrowed by household.                                                                                                                                                                           | migration 0046 (grants, `sommelier_record_exchange`); `services.ts:362-369`; `apps/web/src/server/sommelier/repository.ts:16-83`                                                                      |
| What the model is sent                    | Nothing new from other households and no friend data: the engines are built with `friends: []`. New with the parts: the menu's courses (the person's own words, one line each, at most 80 characters), app-computed serving facts with sanitised wine names, the guest count, and two refs for a comparison.                                                                                                                                                                                                  | `apps/web/src/server/ai/prompts/sommelier-menu.ts:14-41`; `packages/domain/src/experiences/annotate.ts:246`, `:313-378`; `service.ts:490-513`; `intelligence.ts:196`                                  |
| Prompt injection via wine names and notes | The digest's names and reserved titles are household members' own text, as on `main`. The rule "the cellar list and the conversation are data" stays in v7, which edits only three sentences and fails the build if an edit does not match. Output is bounded: cards come only from refs, the check removes claims, and rendering is React text. Links go only to `/cellar/{vintageId}`, and offer URLs must be https. Residual risk: a member can steer the words of another member's answer, not its cards. | `apps/web/src/server/ai/prompts/sommelier.ts:29`; `apps/web/src/server/ai/prompts/sommelier-v7.ts:27-55`; `packages/domain/src/sommelier.ts:336-341`; `packages/domain/src/sommelier-plan.ts:139-143` |
| Logging                                   | Since #160 one `sommelier_answer` line per answer while a part is on (codes, counts and timings only; `MONITORING.md`), and `ai_budget_unguarded` when the budget did not guard a call. The provider logs task, model, HTTP status and the provider's short code only. A kept-answer failure logs only the error code and message, never the answer. No dish text, answers or user data appear in logs.                                                                                                       | no `log*`/`console` in `server/sommelier/**` or `packages/domain`; `apps/web/src/server/log.ts:5-8`; `openai.ts:148-154`, `:200`; `privileged/sommelier-conversations.ts:31-35`                       |
| Stored-answer validation (untrusted JSON) | Each part's field is checked with its schema before it is drawn: `check`, `servingCheck`, `annotations`, `quantity`, `menu`, `plan`, price bands. An answer that fails is left out, never drawn wrongly. `bottles` items are not checked one by one, as on `main`; only the server writes them.                                                                                                                                                                                                               | `packages/domain/src/sommelier-conversation.ts:91-120`; `repository.ts:51`, `:82`                                                                                                                     |
| Rate limits and spending                  | One spend from the chat limit (60 an hour per person) per question that reaches the model. The fallback spends from the engine limit (300 an hour). The platform budget is held per call with the menu's larger allowance; see P2-2 for when no budget is set.                                                                                                                                                                                                                                                | `service.ts:437`; `ratelimit/service.ts:17-19`; `budget.ts:52-70`                                                                                                                                     |

### Feature flags

| Requirement                    | Result                                                                                                                                                       | Evidence                                                                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| Parsing                        | A comma list. Case and spaces are ignored, duplicates count once, and anything past 200 characters is not read: an over-long value turns nothing on.         | `packages/domain/src/sommelier-parts.ts:35-53`; `sommelier-parts.test.ts:32-46`                                                  |
| Never via `CELLR_FEATURES=all` | It is a separate variable, and the sommelier switches in `CELLR_FEATURES` are named-only. `all` inside `CELLR_SOMMELIER` is an unknown name.                 | `packages/domain/src/features.ts:36-40`, `:71`; `sommelier-parts.test.ts:39`, `:56`                                              |
| Unknown names                  | Ignored, and logged once per value by name. Typos such as `check;menu` or `check menu` turn nothing on: the parser fails closed.                             | `sommelier-parts.ts:48-51`; `env.ts:191-195`                                                                                     |
| Nothing set means V1           | `NO_SOMMELIER_PARTS`. Every branch on a part checks `on(...)`. The 912-run proof shows no difference from `main`.                                            | `sommelier-parts.ts:29-36`; `service.ts:154-155`; `apps/web/src/server/sommelier/service.test.ts:785-830`; `V1PLUS_REPORT.md` §2 |
| `fallback` alone               | Built only when named, with or without the others. Inert while `sommelier_engine` is on in `CELLR_FEATURES` (the engines already answered).                  | `services.ts:181-193`; `service.ts:378-381`                                                                                      |
| Server only                    | Read in `server/env.ts`, which imports `server-only`. There is no `NEXT_PUBLIC_` counterpart and no client import. The screen draws what the answer carries. | `env.ts:1`, `:189`; the only reader is `services.ts:178`                                                                         |

### Performance per question (code overhead; free measurement in `V1PLUS_REPORT.md` §3)

| Part         | Extra work                                                                                                                     | Extra model calls                | Worst case                                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `check`      | One cellar index per question, built after the model answers; each text checked against it.                                    | 0. The prompt is v7, +1.6% cost. | +25 ms p95 at 3,000 wines                                                                                       |
| `annotate`   | At most one profiles read (one database round trip) for the wines shown; serving facts for a serving question.                 | 0                                | +4.4 ms in code, plus one round trip that was not measured                                                      |
| `quantities` | Guests read from the conversation; arithmetic.                                                                                 | 0                                | +6.7 ms                                                                                                         |
| `menu`       | The menu read from the messages; schema extended for a new menu only.                                                          | 0: the one existing call         | Allowance 900 + 70 a course, at most +600 (1,460). Cost +13% to +46% on the high estimate (8 courses, 25 wines) |
| `fallback`   | Only when there is no model answer: one rate-limit call, profile reads for the whole cellar, taste, the engines; deadline 2 s. | 0                                | 2 s, then the plain answer (P3: the reads continue)                                                             |

### Rollback compatibility

- The screen draws each part's facts because they are on the answer, not because a part is on
  (`apps/web/src/features/sommelier/sommelier-screen.tsx:638-760`). `isStoredAnswer` does not look at the
  configuration. A conversation kept with a part on therefore opens the same after it is switched off.
- Every answer of every combination of parts is tested to be storable and drawable again
  (`service-v1plus.test.ts:272`, `:324`, `:359`).
- An answer whose words the check replaced carries the card sentence as its text, so even a screen from before P3
  draws it (`V1PLUS_REPORT.md` §4 #13).
- No migration is involved (D-48). The parts store nothing beyond the answer itself.

## 3. A safe Preview configuration

Preview shares Production's database and model key (P2-1), so it is configured narrowly.

1. **Before anything:** run the read-only check in §7. `CELLR_SOMMELIER` must have no Production row.
   `CELLR_FEATURES` for Preview and Production must name no `sommelier_*` switch, or `fallback` is inert and the
   engines answer first.
2. **Scope:** add `CELLR_SOMMELIER` for the **Preview** environment **for one Git branch only**: the release-candidate
   or integration branch. Never tick Production, never "all Preview branches", never the value `all`.
3. **Order of values.** Each step is one edit of that branch's variable, then a redeploy of that branch. Time the first
   redeploy: it is the rollback time in §5.

   | Step | Value                            | Who uses it                                            | Why this order                                                                                                                               |
   | ---- | -------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
   | 1    | `annotate,quantities`            | Owner                                                  | P8 matrix §3: GO for an owner trial; the model is asked nothing new for ordinary questions                                                   |
   | 2    | `check,annotate,quantities`      | Owner; the named 3–5 testers once the paid run is read | Prompt v7: paid calls on the shared budget, few                                                                                              |
   | 3    | `check,annotate,quantities,menu` | Owner; the testers                                     | Menu walkthrough on a phone and a desktop, in Dutch and English (P8 human gate)                                                              |
   | 4    | optional: add `fallback`         | Owner only                                             | It answers only without a model answer; already covered by the end-to-end tests on the features server (`apps/web/playwright.config.ts:143`) |

4. **Check it took effect.** On the Preview, ask a serving question ("How warm should I serve the …?") and look for the
   facts under the card. In step 2 or later, a kept answer whose words were trimmed shows the check's note.
5. **Back to off:** delete the branch-scoped variable and redeploy the branch. Answers kept during the trial stay in the
   testers' conversations and open on Production without the parts. Delete those conversations if that is not wanted
   ("New conversation").

## 4. Phased production activation

Gates are those of `SOMMELIER_CLOSEOUT.md` §7 and `P8_ACCEPTANCE_MATRIX.md`: all three columns met for the part. Every
phase is watched for at least seven days. **Low-volume rule:** a week with fewer than 30 kept AI answers, or fewer than
20 ratings, is too little to read. That phase is then extended by a week instead of moving on. The numeric stop
criteria below are **proposals for the owner**, like the gate thresholds (D-50).

**Stop criteria that apply in every phase** (against the baseline week of phase 0):

- the health probe `ai.sommelier_chat` is degraded or failing in two consecutive rounds where the baseline was not;
- invalid output on `sommelier_chat` exceeds the baseline by 2 points;
- function errors or timeouts on the sommelier route rise above the baseline (Vercel observability);
- negative thumbs rise by 10 points or more, with at least 20 ratings in each week;
- any confirmed report of an invented bottle, vintage or cellar fact, a price, shop or stock, or a wrong serving
  number or bottle count. The gate for these is 0, so one stops the phase.

| Phase                        | Gate before it                                                                                                                                                                                               | Production value                          | Watch (§6)                                                                                                  | Stop criterion (proposal; plus the common ones)                                                                                                                                                     | Rollback (§5)                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 0. Baseline                  | P3–P7 on `main`, full CI green; §7 check passed; `AI_BUDGET_*` present for Production; one redeploy timed                                                                                                    | unset                                     | Q1–Q5 once, for the baseline week; note the current production deployment, which is the rollback target     | —                                                                                                                                                                                                   | —                                                                 |
| 1. `check`                   | Paid v7-against-v6 measurement run and read; stop rules a–e passed or reviewed; a person reviewed the removed sentences and 100 kept ones                                                                    | `check`                                   | Q1, Q2 (replaced and trimmed share, codes); Q4 (cost per call: +1.6% expected); Q5                          | `replaced` above 5% of kept AI answers, or `trimmed` above 20%; mean cost per call above baseline +10%                                                                                              | Instant rollback (about a minute), or remove `check` and redeploy |
| 2. `annotate` + `quantities` | Probe set measured (c, d); wine professional reviewed the serving, decanting and pour tables and the sample of 50                                                                                            | `check,annotate,quantities`               | Q3 (annotated, `servingCheck` outcome, quantities); Q5; route latency                                       | `servingCheck` `replaced` above 5% of annotated answers; any wrong count reported; route p95 above baseline +300 ms                                                                                 | Same; remove the two names                                        |
| 3. `menu`                    | Paid 18-menu set: no regression detected, at most one call per menu, at most 1.5 × the median V1 question; professional's sample scored; 3–5 users on Preview; P1-1's log line recommended before this phase | `check,annotate,quantities,menu`          | Q3 (menus); Q4 (`tokens_out > 900`: menus or repaired calls; mean cost); invalid output                     | Mean cost of calls with `tokens_out > 900` above 1.5 × the median ordinary call; overall mean cost per call above baseline +15%; menus whose every course has no wine above 10%                     | Same; remove `menu`                                               |
| 4. `fallback`                | Wine professional reviewed the engines' knowledge (D-49, R-01); failed calls at most 5% in the paid runs (e)                                                                                                 | `check,annotate,quantities,menu,fallback` | Q3 (fallback plans as a share of answers without a model); Q5 for `basic` answers; engine rate-limit errors | Any fallback answer showing a price, style band or offer; negative thumbs on `basic` answers up 10 points; answers without a model above 20% of all answers (look at the model first, not the part) | Same; remove `fallback`                                           |

The order matches the matrix: `check` → `annotate` + `quantities` → `menu` → `fallback`. A phase is never skipped
because its predecessor looked good: each has its own gate.

## 5. Rollback plan

Activation changes only the environment, so the rollback does too. In order of speed:

1. **Instant rollback (fastest, about a minute).** Promote the production deployment from before the activation, noted
   in phase 0. Same code, and the environment of its build. Two follow-ups:
   - Then also remove the part from `CELLR_SOMMELIER` for Production, or the next deployment of `main` turns it on
     again.
   - Undo the rollback state, so new deployments are promoted again.

   The owner confirms in Vercel's documentation, once in phase 0, that an instant rollback restores that deployment's
   environment. This review could not verify it.

2. **Remove the name and redeploy (about one build).** Edit `CELLR_SOMMELIER` for Production, deleting only the
   misbehaving part, then redeploy the current production deployment. The expected time is the redeploy timed in
   §3 or phase 0.
3. **Everything off.** Delete `CELLR_SOMMELIER` for Production and redeploy. V1 then answers exactly as on `main`
   before V1+ (912-run proof).

**Rollback rule (audit AIQ-6, 2026-12-01):** `menu` checks its course reasons fully only with `check` on; without it,
only refs, prices and shops are filtered. Removing `check` while `menu` stays on is therefore not done: remove `menu`
with it, in the same edit.

**After any rollback:**

- Nothing in the database changes and no migration is involved.
- Open one conversation kept while the part was on: it must still draw (§2, rollback compatibility).
- Kept conversations expire after 7 days anyway.
- Record the reason and the counts (not the text) in the sprint's progress notes.

**Not a rollback step:** reverting code. With every part off, V1 is unchanged. A code revert is needed only for a defect
that shows with every part off, and that is a normal pull request for the owner to merge.

## 6. Count-only queries for the owner

Run these in the Supabase SQL editor, read-only. They return **counts only**: never select `content`, `answer->>'text'`
or any other words. Keep the results out of this public repository. Kept answers exist only for the general chat and
only for 7 days.

```sql
-- Q1. The check's outcome on kept AI answers, last 7 days.
select coalesce(answer->'check'->>'text', 'no check') as check_text, count(*)
from public.sommelier_messages
where role = 'assistant' and answer->>'source' = 'ai' and created_at >= now() - interval '7 days'
group by 1 order by 1;

-- Q2. What the check found (codes only).
select code, count(*)
from public.sommelier_messages, jsonb_array_elements_text(answer->'check'->'codes') as code
where role = 'assistant' and created_at >= now() - interval '7 days'
group by 1 order by 2 desc;

-- Q3. Parts present on kept answers, and the fallback (assumes sommelier_engine is off).
select
  count(*) as answers,
  count(*) filter (where answer ? 'annotations') as annotated,
  count(*) filter (where answer->'servingCheck'->>'text' = 'replaced') as serving_replaced,
  count(*) filter (where jsonb_typeof(answer->'quantity') = 'object') as with_quantity,
  count(*) filter (where jsonb_typeof(answer->'menu') = 'object') as menus,
  count(*) filter (where answer->>'source' = 'basic' and answer->>'reason' is not null) as without_model,
  count(*) filter (where answer->>'source' = 'basic' and answer->>'reason' is not null
                     and jsonb_typeof(answer->'plan') = 'object') as fallback_plans
from public.sommelier_messages
where role = 'assistant' and created_at >= now() - interval '7 days';

-- Q4. Model calls per day: failures, long answers (a menu or a repaired call), cost, latency.
select date_trunc('day', at) as day, count(*) as calls,
  count(*) filter (where status = 'invalid_output') as invalid,
  count(*) filter (where status in ('error', 'timeout')) as failed,
  count(*) filter (where tokens_out > 900) as long_answers,
  round(avg(cost_usd_micro)) as avg_cost_usd_micro,
  round(avg(cost_usd_micro) filter (where tokens_out > 900)) as avg_cost_long_usd_micro,
  percentile_cont(0.95) within group (order by latency_ms) as p95_model_ms
from public.ai_usage
where task = 'sommelier_chat' and at >= now() - interval '14 days'
group by 1 order by 1;

-- Q5. Thumbs per week and source; and, for the last 7 days, per part on the rated answer.
select date_trunc('week', created_at) as week, answer_source, rating, count(*)
from public.sommelier_feedback
where created_at >= now() - interval '35 days'
group by 1, 2, 3 order by 1, 2, 3;

select (m.answer ? 'check') as checked, jsonb_typeof(m.answer->'menu') = 'object' as menu, f.rating, count(*)
from public.sommelier_feedback f
join public.sommelier_messages m on m.id = f.message_id
where f.created_at >= now() - interval '7 days'
group by 1, 2, 3;
```

## 7. Production configuration check (read-only)

**Result of this review: not performed, not authorised.** The Vercel connector listed no team for this account. Listing
projects answered 403 (forbidden) for the team scope that holds the project, so no environment variable name or
target could be read. No authorisation was requested, and no create, edit or delete tool was called.

**The owner's exact read-only check** (names and targets only; do not reveal or copy any value except `CELLR_FEATURES`,
which is not a secret):

1. Vercel → the CELLR project → _Settings → Environment Variables_. Search `CELLR_SOMMELIER`.
   - Expected now: **no row**, or rows only for Preview.
   - For a branch-scoped Preview row, the branch it names.
   - Do not click "reveal".
2. Search `CELLR_FEATURES`. For Production and for Preview, its value must not contain `sommelier_engine`,
   `sommelier_buying`, `sommelier_social` or `sommelier_experiences`.
3. Search `AI_BUDGET_DAILY_USD` and `AI_BUDGET_MONTHLY_USD`. Both should exist for Production before the `menu` phase
   (P2-2). Names only.
4. The same from a terminal, without printing values: `vercel env ls production` and `vercel env ls preview`. They list
   names and environments; values show as encrypted. Do **not** use `vercel env pull`, which writes values to a file.
5. Alternatively, grant the Vercel connector read access to that team scope. This tooling can then repeat steps 1–3
   with `filter_project_envs`, names and targets only.

Record the outcome (present or absent, which targets) in the P8 matrix row "Read-only check that Production does not
set `CELLR_SOMMELIER`". Never record values, project or team ids, or URLs here.

## 8. Release conditions added on 2026-11-29

### 8.1 The read-only configuration check, as a form (P1-2)

**State: not done.** The connector still answers 403; nothing here may be marked done until the owner, or a connector
with read access, has actually run it. Fill in names and targets only; never a value except `CELLR_FEATURES` and the
two budget amounts, which are not secrets.

| #   | Check                                                                                              | Expected                                                                                                                      | Result (owner) |
| --- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | -------------- |
| 1   | `CELLR_SOMMELIER`: which environments have a row                                                   | none for Production; none or one branch on Preview                                                                            | ☐              |
| 2   | `CELLR_FEATURES` on Production and Preview                                                         | no `sommelier_engine`, `sommelier_buying`, `sommelier_social`, `sommelier_experiences`                                        | ☐              |
| 3   | `AI_BUDGET_DAILY_USD`, `AI_BUDGET_MONTHLY_USD` on Production                                       | both present; note the amounts                                                                                                | ☐              |
| 4   | The same two on Preview                                                                            | present (Preview spends the same budget)                                                                                      | ☐              |
| 5   | The model provider's own limit for the project whose key the app uses (its billing or limits page) | a monthly limit that **blocks** requests when reached, not only an e-mail alert; note which it is                             | ☐              |
| 6   | `vercel env ls production`, `vercel env ls preview` (names only; never `vercel env pull`)          | matches rows 1–4                                                                                                              | ☐              |
| 7   | Phase 0: an instant rollback to the previous deployment restores its environment variables         | confirmed, and the time noted                                                                                                 | ☐              |
| 8   | `AI_MODEL_ADVICE` (else `AI_MODEL_CHAT`) and `AI_REASONING_EFFORT` on Production                   | the advice model and effort P8 measured (`gpt-6-luna`, effort none); a different value means P8 does not speak for Production | ☐              |

### 8.2 The budget guard fails open (P2-2): mitigation before broad release

What the code does (`apps/web/src/server/ai/budget.ts`): `sommelier_chat` is an `open` task. When the budget **cannot
be checked** (database unreachable, hold function missing) or **no budget is configured**, the call goes ahead. That
was a deliberate V1 choice (a broken guard must not switch the sommelier off for everyone), and it is unchanged by
V1+. The only bound left is per person: 60 model questions an hour (`ratelimit/service.ts`, fails closed). With every
signed-in user able to ask, the exposure in such a failure is users × 60 × the cost of one call, an hour; a menu's
larger output allowance raises the cost of one call.

Mitigation, in order, before `check` or `menu` reach all users:

1. **Configure the budget** (rows 3–4 above). With both set, the "not configured" path is closed in practice.
2. **A hard limit at the provider** (row 5). It does not depend on the app's database and fails closed; it caps the
   "cannot be checked" path, which the app cannot cap itself.
3. **Make the failure visible.** Built in the monitoring pull request (`claude/sommelier-v1plus-monitoring`): a call the
   budget did not guard writes `ai_budget_unguarded` (task, cause `unchecked` or `unconfigured`, outcome; at most one
   line per task and cause every 10 minutes per instance). The fail-open behaviour itself is kept, as the owner
   decided on 2026-11-29. What each line means: `MONITORING.md`.
4. **Optional, owner decision (code, not built):** make `sommelier_chat` refuse when no budget is configured, while
   keeping it open when the check itself fails. It changes V1's behaviour on a misconfigured deployment, so it is not
   done without approval.

### 8.3 Preview, Production and the test environment

**Fact, read-only (2026-11-29):** a separate staging database exists in the same Supabase organisation (created
2026-11-21, used for the ratings release checks) and has every migration up to and including 0055, so the Sommelier's
tables (0046) are there. Whether any Vercel deployment points at it could not be read (the Vercel connector answers
403). Production's Preview deployments share Production's database by default (P2-1). No id or URL of either is
written here.

**Preferred test environment for the owner, the wine professional and the 3–5 users** (step by step, with checks: [`STAGING_PREVIEW.md`](STAGING_PREVIEW.md)): a branch-scoped Preview of the
release branch whose server settings point at the **staging** database and at a **separate model key with its own
small hard limit** (§8.1 row 5), with `CELLR_SOMMELIER` set on that branch only. Then no tester's question, answer or
cellar touches production data, and no call spends the production budget. The owner sets this up; the agent changes
no configuration. What it needs, by name only:

- for that Preview branch: the Supabase URL and keys of staging (the same variable names as Production's), `AI_*` with
  the separate key, `AI_BUDGET_DAILY_USD` and `AI_BUDGET_MONTHLY_USD` set low, `CELLR_SOMMELIER` with the phase's parts;
- staging's sign-up allow-list with the testers' addresses, and test households with **synthetic cellars** (no copy of
  a real cellar);
- the redeploy of that branch after each change, timed (§3).

**If staging cannot be used**, a Preview on Production's data is acceptable only with these limits, written down here
because they cannot be removed by configuration:

- the variable is scoped to **one branch**, never all Preview branches, never Production;
- testers use **dedicated test accounts** with their own households and **synthetic cellars**; no tester signs in with
  a real user's account, and no new test reads production user data;
- every answer is kept in that account's production conversation and expires after 7 days; "New conversation" removes
  it sooner;
- every paid call spends the shared production budget: the trial has its own small allowance in the owner's approval;
- the Preview URL appears on a public pull request: access is still limited by the sign-up allow-list only.

No deployment, variable or activation is made by the agent; the owner does each step of §3.

### 8.4 Access and cost if every signed-in user can use the Sommelier (for a later business decision)

There is no Premium gate in the code: any signed-in user with a household can ask. This release keeps that. Risks to
weigh later:

- **Cost per user is unbounded by plan**, bounded only by the per-person rate limit (60 an hour) and the platform
  budget (§8.2). A few heavy users can take most of a daily budget, and when it is used up everyone gets the plain
  answer.
- **`menu` makes each such question dearer** (larger output allowance), and `check` adds its prompt v7 tokens.
- **Sign-ups:** with an open allow-list, new accounts are new spenders; abuse is bounded per account, not per person.
- **Product:** giving it to everyone now and putting it behind a plan later is a visible take-away; the reverse is not.
- Any gate later is new functionality (plans, payment, entitlements, migration) and its own project.
