# Migration 0084 · the sommelier's history

`supabase/migrations/20270103000084_sommelier_multi_conversations.sql`. Written as 0069 (#225), renumbered to 0081
when the stack was brought up to date with `main` (applied migrations there end at 0079), and to 0084 on 2026-12-22:
it is applied **last**, after 0080 (scanner limits), 0082 (AI consent) and 0083 (PIN sign-in), so the Sommelier's
history (release 1.1) never holds up the first iPhone release. Tested locally and in CI only. **Not applied to staging
or production**; that needs the owner's separate go and follows `docs/MIGRATIONS.md` §2e. **It requires 0080
(`20261230000080_rate_limit_visibility.sql`) first**: section 10 repeats 0080's budgets. 0082 and 0083 do not touch
that function.

## 1. What it does

| Object                                               | Change                                                                                                                                                                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `public.sommelier_conversations`                     | New columns `kind` (default `single`), `title`, `title_source`, `pinned_at`; a shape check; `unique (user_id)` replaced by a unique index on `single` rows; an index for the history's list                  |
| Policies `sommelier_conversations_select`, `_delete` | Narrowed to `kind = 'single'` (`alter policy`). The messages' policy follows, because it reads through the first                                                                                             |
| `public.sommelier_messages`                          | New nullable column `client_key` (the app's key of a question) and a unique index on `(user_id, client_key)`. Existing rows keep `null`: their id is their key. No rewrite                                   |
| `private.sommelier_reservations`                     | New, empty. A question of the history being answered (key, household, conversation, token, two-minute expiry). No role has rights on it; only the history's functions use it                                 |
| `private.sommelier_retention`                        | New. One row, `default`, 7 days                                                                                                                                                                              |
| `public.sommelier_record_exchange` (0046)            | Replaced, same signature: only ever finds and replaces `single` rows; keeps the key beside the question, and the key as the question's id where that id is free (as before)                                  |
| `public.sommelier_set_feedback` (0046)               | Replaced, same signature: `single` as before, and answers in a live `multi` conversation                                                                                                                     |
| `public.sommelier_purge_expired` (0046)              | Replaced, same signature: `single` as before, `multi` by its retention, and reservations expired over an hour ago. The pg_cron job is not touched                                                            |
| Ten new public functions, nine private ones          | The history: `MASTER_PLAN.md` §4.2 and `API.md` (a question step by step). None of the person's nine is granted to a client role; the writer, `sommelier_record_exchange_v2`, to the service role only       |
| Nine `*_as_user` calls                               | The server's way to the person's nine, as the verified person (`private.act_as`, 0077). Service role only                                                                                                    |
| `private.app_rate_limits` (0070, 0080)               | Replaced, same signature: 0080's budgets unchanged (uploads 500, scans 200), plus `sommelier_read`, `sommelier_search`, `sommelier_keep` and `sommelier_history` (`LIMITS` in `server/ratelimit/service.ts`) |

No row is changed by the migration. The existing rows get `kind = 'single'` through the column's default, which
Postgres stores without rewriting the table, and `client_key = null`. It is applied in one transaction (as
Supabase applies a migration; `scripts/db-sommelier-conversations-upgrade.sh` applies it so too) and waits at most
5 seconds for a table lock.

## 2. Compatibility, in both directions

| Situation                                                                    | What happens                                                                                                                                                                                                                                                                   |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Migration applied, application of today (or the new one with the switch off) | Exactly today's behaviour. The application's direct reads see one `single` conversation; its writer and its "new conversation" touch `single` rows only                                                                                                                        |
| New application, migration not applied yet                                   | With the switch off: today's behaviour (nothing new is called). With the switch on: the history's functions are missing, the history shows its error state and answers are given but not kept. So: migrate first, then switch on                                               |
| Switch on, later off again, or the application rolled back                   | History conversations stay in the database, invisible and untouched by the old code path, and are there again when the switch returns. They keep expiring by the configured retention. The person starts a fresh `single` conversation meanwhile                               |
| A live `single` conversation when the switch goes on                         | It joins the history the first time the history is listed or written for that person: same id, same messages, same ratings, titled from its first question. An expired one is deleted, never adopted. A question of it sent again is answered from it (by its id), never twice |
| Switch off after it was on: rating                                           | `PUT /sommelier/feedback` does not know the switch: a person can still rate an answer of their own kept in the history (an id only a screen that showed it has). A rating changes no conversation and makes nothing readable (`API.md`, after a rollback)                      |

Proof: `supabase/tests/99_sommelier_multi_conversations.test.sql` ("today's conversation next to a history") and
`scripts/db-sommelier-conversations-upgrade.sh`, which applies 0084 to a database that already holds conversations
and compares every row before and after.

## 3. Undo

Forward-only, like every migration (`docs/MIGRATIONS.md` rule 2): the undo is switching `sommelier_conversations`
off, which needs no database change. If the objects themselves must go, that is a new migration which first decides
what happens to history conversations (delete them, or keep the newest per person as `single`); it is deliberately
not written in advance.

## 4. Order for production (for the owner's go, not done)

1. Release the migration by `docs/MIGRATIONS.md` §2e, last: after 0080, 0082 and 0083 (merge with the switch off, then apply, staging first). Nothing
   visible changes; the database suite runs against the real stack in CI; check
   `select jobname, active from cron.job where jobname = 'sommelier-conversations-purge'` still shows the job.
2. Decide D1 and D2 (`RETENTION-AND-PRIVACY.md`), and update the privacy statement if D1 is not 7 days.
3. Merge the screens (C, D, E) with the switch still off.
4. If D1 is not 7 days: first `select public.sommelier_purge_expired();` (so nothing that is already past 7 days
   becomes alive again under the longer retention), then one statement by the owner,
   `update private.sommelier_retention set inactive_days = <days or null>, changed_at = now(), changed_by = '<who>' where tier = 'default';`
5. **Hard gate before the switch goes on:** the clean-up job must exist and be active in production
   (`select jobname, active from cron.job where jobname = 'sommelier-conversations-purge'` returns one active
   row). It is the only thing that deletes an expired history conversation (a dead conversation is hidden at once, but
   stored until the job runs); the history of someone who left a household goes at once (§9), and the job stays its
   safety net. 0046 only warns when it
   cannot schedule the job, so a missing job is silent.
6. Deploy the application with the switch off; verify; then add `sommelier_conversations` to `CELLR_FEATURES` and to
   the production-equivalent CI profile in the same change (`PROD-EQUIVALENT-CI.md` §3.4).

## 5. Checks after applying (read-only)

```sql
select kind, count(*) from public.sommelier_conversations group by kind;            -- only 'single' before the switch
select tier, inactive_days from private.sommelier_retention;                          -- default | 7
select polname, pg_get_expr(polqual, polrelid) from pg_policy
 where polrelid = 'public.sommelier_conversations'::regclass;                         -- both name kind = 'single'
select has_function_privilege('authenticated', 'public.sommelier_record_exchange_v2(uuid,uuid,uuid,uuid,uuid,text,jsonb,text,text)', 'execute'); -- false
select has_table_privilege('service_role', 'private.sommelier_reservations', 'select'); -- false
select count(*) from public.sommelier_messages where client_key is not null;          -- 0 before the switch, unless the app of after asked
select has_function_privilege('authenticated', 'public.sommelier_list_conversations(uuid,integer,boolean,timestamptz,uuid)', 'execute'); -- false
select has_function_privilege('authenticated', 'public.sommelier_list_conversations_as_user(uuid,uuid,integer,boolean,timestamptz,uuid)', 'execute'); -- false
select tgname, tgenabled from pg_trigger
 where tgrelid = 'public.household_members'::regclass and tgname = 'household_members_sommelier_forget'; -- one row, O
select has_function_privilege('service_role', 'private.sommelier_forget_member()', 'execute'); -- false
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
- Search reads the person's own messages without an index. At 7 days that is a few rows; before retention is
  raised it needs a stored text column or a time limit on the function (`PERFORMANCE-AND-COST.md`).
- Settled by the third review (§9): a person who left a household and returned before the hourly clean-up had their
  history there back. Their conversations now go when the membership ends.

## 7. After the security review of the foundation (2026-12-22)

Changed in this migration before anything applied it (per finding of the review of pull request #271):

- **Destructive scope.** `sommelier_delete_conversation` takes the household as well and deletes only there; the
  server checks the household the screen sent (`API.md`).
- **Keys.** A question's key is no longer the primary key everybody shares: the history's questions get one of the
  database's own, with the key beside it, unique per person. Two people with the same key are kept apart; a refusal
  says nothing about anybody else's questions. Old rows (no key) are found by their id, the person's own only.
- **Replay and retries.** `sommelier_find_exchange` is replaced by `sommelier_begin_exchange`: the key is reserved
  atomically before the model is asked (two minutes, given back by `sommelier_release_exchange` on failure, cleaned
  up hourly), the writer keeps the answer only with the reservation's token, and a key used for another conversation
  is refused. Concurrent first submissions are answered once.
- **"Delete all" racing an answer.** Settled: "delete all" (and a delete of the conversation) takes the reservations
  with it, so an answer still with the model is given but not kept afterwards.
- **Bounds.** At most 50 pinned per person and household; the 1,000 conversations count the pinned too (the least
  recently used unpinned goes); a page of a conversation starts at most 100 exchanges back; two new budgets,
  `sommelier_read` and `sommelier_keep`, beside `sommelier_search` and `sommelier_history`.

## 8. After the second review of the foundation (2026-12-22)

Changed in this migration before anything applied it:

- **A waiting duplicate never undoes a delete.** `sommelier_begin_exchange` answers `busy` with a ticket (never the
  token), and a new `sommelier_await_exchange` (reads only) tells the waiting request whether that same reservation
  still holds, the question was answered meanwhile, or the reservation is gone. Gone: the waiting request ends
  without asking (the server's 409, `API.md`). Before, it reserved again after "delete all" and kept its answer in
  a new conversation.
- **One rule for where an answer may be replayed from** (`private.sommelier_kept`), for reserving, waiting and
  storing alike: only the conversation named (none named: the conversation that question began). Storing an answer
  whose key the writer of before kept in another conversation meanwhile is `key_conflict`, nothing is stored, and the
  server gives the reservation back.
- **Today's writer and the key.** It refuses a key the person already used for a question kept elsewhere
  (`key_conflict`): never a second question under one key. It still keeps the key as the question's id where nobody
  has that id, for the app live before 0084; the app of this release looks questions up by the key.
- **The conversation of before joins the history only in the household asked in**, and within the 1,000 (the same
  eviction as a new conversation, `private.sommelier_evict`).
- **Release:** a rehearsal of the migration's lock time at production's table sizes, on staging, before production
  (`docs/MIGRATIONS.md` §2e).

## 9. After the third review of the foundation (2026-12-23)

Changed in this migration before anything applied it:

- **Leaving ends the history there, at once.** A trigger on `household_members` (`private.sommelier_forget_member`,
  after delete, no role may call it) deletes the person's conversations of that household, of both kinds, and their
  reservations, in the transaction that ends the membership: leaving, being removed, and the cascades of deleting
  the household or the account alike (those deletes already removed the rows; the trigger then finds nothing). So
  rejoining before the clean-up gives nothing back (`RETENTION-AND-PRIVACY.md`), and an answer being written
  meanwhile is refused as `not_a_member`, which the server tells apart from a failure to keep and withholds.
- **A new question removes only its own key's expired reservation**, never another's of the same person.
- **Only live pins count** towards the 50: a pinned conversation past its retention no longer blocks a new pin.
- **Release:** the rehearsal in `docs/MIGRATIONS.md` §2e was rewritten to be runnable: synthetic users with one
  conversation each (0046 allows one per person), no paid provider, and what was kept checked, not only the status.
  It says that the locks are held for the whole transaction and that `lock_timeout` is no cap on that. After the
  switch has been on, the oldest app to roll back to is this release's (§2e).
