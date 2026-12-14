# Migration 0069 · the sommelier's history

`supabase/migrations/20261219000069_sommelier_multi_conversations.sql`. Written and tested locally only. **Not
applied to staging or production**; that needs the owner's separate go and follows `docs/MIGRATIONS.md` §2.

## 1. What it does

| Object                                               | Change                                                                                                                                                                                      |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `public.sommelier_conversations`                     | New columns `kind` (default `single`), `title`, `title_source`, `pinned_at`; a shape check; `unique (user_id)` replaced by a unique index on `single` rows; an index for the history's list |
| Policies `sommelier_conversations_select`, `_delete` | Narrowed to `kind = 'single'` (`alter policy`). The messages' policy follows, because it reads through the first                                                                            |
| `private.sommelier_retention`                        | New. One row, `default`, 7 days                                                                                                                                                             |
| `public.sommelier_record_exchange` (0046)            | Replaced, same signature: only ever finds and replaces `single` rows                                                                                                                        |
| `public.sommelier_set_feedback` (0046)               | Replaced, same signature: `single` as before, and answers in a live `multi` conversation                                                                                                    |
| `public.sommelier_purge_expired` (0046)              | Replaced, same signature: `single` as before, `multi` by its retention. The pg_cron job is not touched                                                                                      |
| Nine new public functions, eight private ones        | The history: `MASTER_PLAN.md` §4.2                                                                                                                                                          |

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
`scripts/db-sommelier-conversations-upgrade.sh`, which applies 0069 to a database that already holds conversations
and compares every row before and after.

## 3. Undo

Forward-only, like every migration (`docs/MIGRATIONS.md` rule 2): the undo is switching `sommelier_conversations`
off, which needs no database change. If the objects themselves must go, that is a new migration which first decides
what happens to history conversations (delete them, or keep the newest per person as `single`); it is deliberately
not written in advance.

## 4. Order for production (for the owner's go, not done)

1. Decide D1 and D2 (`RETENTION-AND-PRIVACY.md`), and update the privacy statement if D1 is not 7 days.
2. Staging: apply by §2; run the database suite against the real stack (CI does); check
   `select jobname, active from cron.job where jobname = 'sommelier-conversations-purge'` still shows the job.
3. Production: apply by §2. Nothing visible changes.
4. If D1 is not 7 days: one statement by the owner,
   `update private.sommelier_retention set inactive_days = <days or null>, changed_at = now(), changed_by = '<who>' where tier = 'default';`
5. Deploy the application with the switch off; verify; then add `sommelier_conversations` to `CELLR_FEATURES` and to
   the production-equivalent CI profile in the same change (`PROD-EQUIVALENT-CI.md` §3.4).

## 5. Checks after applying (read-only)

```sql
select kind, count(*) from public.sommelier_conversations group by kind;            -- only 'single' before the switch
select tier, inactive_days from private.sommelier_retention;                          -- default | 7
select polname, pg_get_expr(polqual, polrelid) from pg_policy
 where polrelid = 'public.sommelier_conversations'::regclass;                         -- both name kind = 'single'
select has_function_privilege('authenticated', 'public.sommelier_record_exchange_v2(uuid,uuid,uuid,uuid,text,jsonb,text,text)', 'execute'); -- false
```
