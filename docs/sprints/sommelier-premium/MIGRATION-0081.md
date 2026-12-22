# Migration 0081 · the sommelier's history

`supabase/migrations/20261231000081_sommelier_multi_conversations.sql`. Written as 0069 (#225) and renumbered to 0081
when the stack was brought up to date with `main` (applied migrations there end at 0079). Tested locally and in CI
only. **Not applied to staging or production**; that needs the owner's separate go and follows `docs/MIGRATIONS.md`
§2e. **It requires 0080 (`20261230000080_rate_limit_visibility.sql`) first**: section 10 repeats 0080's budgets.

## 1. What it does

| Object                                               | Change                                                                                                                                                                                      |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `public.sommelier_conversations`                     | New columns `kind` (default `single`), `title`, `title_source`, `pinned_at`; a shape check; `unique (user_id)` replaced by a unique index on `single` rows; an index for the history's list |
| Policies `sommelier_conversations_select`, `_delete` | Narrowed to `kind = 'single'` (`alter policy`). The messages' policy follows, because it reads through the first                                                                            |
| `private.sommelier_retention`                        | New. One row, `default`, 7 days                                                                                                                                                             |
| `public.sommelier_record_exchange` (0046)            | Replaced, same signature: only ever finds and replaces `single` rows                                                                                                                        |
| `public.sommelier_set_feedback` (0046)               | Replaced, same signature: `single` as before, and answers in a live `multi` conversation                                                                                                    |
| `public.sommelier_purge_expired` (0046)              | Replaced, same signature: `single` as before, `multi` by its retention. The pg_cron job is not touched                                                                                      |
| Nine new public functions, eight private ones        | The history: `MASTER_PLAN.md` §4.2. None of the person's eight is granted to a client role                                                                                                  |
| Eight `*_as_user` calls                              | The server's way to the person's eight, as the verified person (`private.act_as`, 0077). Service role only                                                                                  |
| `private.app_rate_limits` (0070, 0080)               | Replaced, same signature: 0080's budgets unchanged (uploads 500, scans 200), plus `sommelier_search` and `sommelier_history` (`LIMITS` in `server/ratelimit/service.ts`)                    |

No row is changed by the migration. The existing rows get `kind = 'single'` through the column's default, which
Postgres stores without rewriting the table.

## 2. Compatibility, in both directions

| Situation                                                                    | What happens                                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Migration applied, application of today (or the new one with the switch off) | Exactly today's behaviour. The application's direct reads see one `single` conversation; its writer and its "new conversation" touch `single` rows only                                                                                          |
| New application, migration not applied yet                                   | With the switch off: today's behaviour (nothing new is called). With the switch on: the history's functions are missing, the history shows its error state and answers are given but not kept. So: migrate first, then switch on                 |
| Switch on, later off again, or the application rolled back                   | History conversations stay in the database, invisible and untouched by the old code path, and are there again when the switch returns. They keep expiring by the configured retention. The person starts a fresh `single` conversation meanwhile |
| A live `single` conversation when the switch goes on                         | It joins the history the first time the history is listed or written for that person: same id, same messages, same ratings, titled from its first question. An expired one is deleted, never adopted                                             |

Proof: `supabase/tests/99_sommelier_multi_conversations.test.sql` ("today's conversation next to a history") and
`scripts/db-sommelier-conversations-upgrade.sh`, which applies 0081 to a database that already holds conversations
and compares every row before and after.

## 3. Undo

Forward-only, like every migration (`docs/MIGRATIONS.md` rule 2): the undo is switching `sommelier_conversations`
off, which needs no database change. If the objects themselves must go, that is a new migration which first decides
what happens to history conversations (delete them, or keep the newest per person as `single`); it is deliberately
not written in advance.

## 4. Order for production (for the owner's go, not done)

1. Release the migration by `docs/MIGRATIONS.md` §2e, after 0080 (merge with the switch off, then apply, staging first). Nothing
   visible changes; the database suite runs against the real stack in CI; check
   `select jobname, active from cron.job where jobname = 'sommelier-conversations-purge'` still shows the job.
2. Decide D1 and D2 (`RETENTION-AND-PRIVACY.md`), and update the privacy statement if D1 is not 7 days.
3. Merge the screens (C, D, E) with the switch still off.
4. If D1 is not 7 days: first `select public.sommelier_purge_expired();` (so nothing that is already past 7 days
   becomes alive again under the longer retention), then one statement by the owner,
   `update private.sommelier_retention set inactive_days = <days or null>, changed_at = now(), changed_by = '<who>' where tier = 'default';`
5. **Hard gate before the switch goes on:** the clean-up job must exist and be active in production
   (`select jobname, active from cron.job where jobname = 'sommelier-conversations-purge'` returns one active
   row). It is the only thing that deletes an expired history conversation or the history of someone who left a
   household (a dead conversation is hidden at once, but stored until the job runs). 0046 only warns when it
   cannot schedule the job, so a missing job is silent.
6. Deploy the application with the switch off; verify; then add `sommelier_conversations` to `CELLR_FEATURES` and to
   the production-equivalent CI profile in the same change (`PROD-EQUIVALENT-CI.md` §3.4).

## 5. Checks after applying (read-only)

```sql
select kind, count(*) from public.sommelier_conversations group by kind;            -- only 'single' before the switch
select tier, inactive_days from private.sommelier_retention;                          -- default | 7
select polname, pg_get_expr(polqual, polrelid) from pg_policy
 where polrelid = 'public.sommelier_conversations'::regclass;                         -- both name kind = 'single'
select has_function_privilege('authenticated', 'public.sommelier_record_exchange_v2(uuid,uuid,uuid,uuid,text,jsonb,text,text)', 'execute'); -- false
select has_function_privilege('authenticated', 'public.sommelier_list_conversations(uuid,integer,boolean,timestamptz,uuid)', 'execute'); -- false
select has_function_privilege('authenticated', 'public.sommelier_list_conversations_as_user(uuid,uuid,integer,boolean,timestamptz,uuid)', 'execute'); -- false
```

## 6. After the independent reviews (2026-12-14)

Changed in this migration before anything applied it:

- The clean-up is set-based: `multi` conversations past their retention are deleted by an index on
  `last_activity_at`, the ones of people who left by an anti-join; it no longer calls two functions per row.
- A plain index on `user_id`: the cascade of an account deletion names no kind and could use neither partial index.
- The cursor of a conversation's messages (`nextBefore`) is a count within that conversation, not the messages'
  shared sequence, whose gaps would say how much everyone else asked.

Known and accepted, for the owner's attention (none changes what another person can reach):

- Settled when the stack was brought up to date with `main` (2026-12-22): the history's functions were granted to
  `authenticated`, so a signed-in person could call them through the Data API without the application, past its
  switch and rate limits (and adopt their live conversation into a history while the switch was off). Since the
  direct-client hardening (0070–0079) such functions are the server's: none of the person's eight is granted to a
  client role, and the server runs them as the person through their `*_as_user` calls (service role only).
  `sommelier_set_feedback` (0046) stays callable by sessions, as on `main`.
- Pinned conversations do not count towards the 1,000 per person and household.
- Search reads the person's own messages without an index. At 7 days that is a few rows; before retention is
  raised it needs a stored text column or a time limit on the function (`PERFORMANCE-AND-COST.md`).
- A person who leaves a household and returns before the hourly clean-up has their history there back, as the one
  conversation of 0046 does.
- A first question that is still with the model when "delete all" runs is kept afterwards as a new conversation
  (the screen does not offer "delete all" while a question is on its way; another device could).
