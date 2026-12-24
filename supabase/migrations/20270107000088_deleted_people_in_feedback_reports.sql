-- A report about someone goes when their account does, also when it came in as feedback. EXPAND: one index, two private
-- functions, and two existing functions replaced with the same name, arguments and kind of answer:
-- public.account_deletion_ready (0085) and public.content_reports_purge (0086). The server needs no change and works on
-- both sides of it. Apply after 0085, 0086 and 0087 (docs/MIGRATIONS.md, "Release 0088").
--
-- Report on a label photo or a tasting of a household sends feedback (features/report/report.ts, in the web app and in
-- the iPhone app): a row of the person who reports, whose text names the person reported by their id. The row follows
-- its sender's account only, so that id stayed after the reported person had deleted theirs.
--
-- The row is DELETED, not only the id taken out of it:
-- - what was reported is gone: a photo and a tasting are deleted with the account, so nothing is left to judge;
-- - the sender's own words are about this person and can name them. No database can tell, so a row without the id could
--   still say who it was;
-- - it is what 0086 does with a report in the reports queue: the reported person gone, the report goes.
-- The price: words in it about a third person go too. A report is about one item of one person, so what someone else did
-- has a report of its own, which stays.
--
-- Which rows: only the exact form both apps write, and only by its fixed first lines (feedback_report_author). Feedback
-- that only mentions an id, in any place or way, is never touched, and an id among the words a reporter adds does not
-- count: those come after the fixed lines. Whoever types the whole form into the feedback page by hand can make one row
-- go, and that is their own.
--
-- When: in the last check before the sign-in is deleted, and only when its answer is "ready". Not in an earlier step: a
-- deletion can still be refused there (the only owner of a household), and nobody may lose the reports about them by
-- starting a deletion and keeping the account. The daily purge (content-reports-purge) takes what the check cannot see: a
-- report sent at that moment or later, one that was locked, and an account deleted another way (the dashboard). This
-- file runs that part once, for people who are already gone. There is no trigger or foreign key on purpose: two people
-- who reported each other and delete their accounts at once would then wait for each other's rows.
-- Waiting for a table lock is bounded: a busy table aborts the step cleanly, to be retried.
set local lock_timeout = '5s';

-- Whom a feedback row reports, or null: it is no report of the apps. Every fixed part must be there and in its place: the
-- category, no device, the kind in the location, and the first four lines of the text (both kinds the same).
create function private.feedback_report_author(p_row public.beta_feedback) returns uuid
  language sql immutable set search_path = '' as $$
  select m[2]::uuid
    from regexp_match(p_row.message,
           '^Content report from the (?:website|app)''s Report action\.\nkind: (photo|tasting)\nid: [A-Za-z0-9_-]{1,64}\nauthor: ([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\n|$)') m
   where p_row.category = 'other' and p_row.device is null and p_row.location = 'report: ' || m[1]
$$;

-- The few rows that can be a report, so that a deletion does not read all feedback.
create index beta_feedback_reports_idx on public.beta_feedback (id) where location in ('report: photo', 'report: tasting');

-- Deletes reports that came in as feedback and answers how many: those about p_user, or for null those about anyone who
-- has no account (any more). At most p_limit (null: all). It never waits for a row: one that is locked is skipped.
create function private.drop_feedback_reports(p_user uuid, p_limit int) returns int
  language plpgsql volatile security definer set search_path = '' as $$
declare ids uuid[];
begin
  select coalesce(array_agg(s.id), '{}') into ids
    from (select f.id from public.beta_feedback f
           where f.location in ('report: photo', 'report: tasting')
             and case when p_user is not null then private.feedback_report_author(f) = p_user
                      else private.feedback_report_author(f) is not null
                           and not exists (select 1 from auth.users u where u.id = private.feedback_report_author(f)) end
           order by f.id limit p_limit for update of f skip locked) s;
  delete from public.beta_feedback f where f.id = any (ids);
  return cardinality(ids);
end $$;

revoke all on function private.feedback_report_author(public.beta_feedback), private.drop_feedback_reports(uuid, int)
  from public, anon, authenticated, service_role;

-- As 20270104000085, except that a check that answers "ready" takes the reports about the person that came in as
-- feedback. Same signature and answer; create or replace keeps its grants.
create or replace function public.account_deletion_ready(p_user uuid) returns jsonb
  language plpgsql volatile security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  remaining jsonb;
  stuck uuid[];
  v_ready boolean;
begin
  if p_user is null then raise exception 'invalid_arguments' using errcode = '22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(private.account_deletion_key(p_user));
  update private.account_deletions d set seen_at = clock_timestamp() where d.user_id = p_user;
  if not found then return jsonb_build_object('ready', false, 'started', false); end if;
  select coalesce(array_agg(m.household_id order by m.household_id), '{}') into stuck
    from public.household_members m
   where m.user_id = p_user and m.role = 'owner'
     and exists (select 1 from public.household_members o where o.household_id = m.household_id and o.user_id <> p_user)
     and not exists (select 1 from public.household_members o
                      where o.household_id = m.household_id and o.user_id <> p_user and o.role = 'owner');
  remaining := jsonb_build_object(
    'households', (select count(*) from public.household_members m
                    where m.user_id = p_user
                      and not exists (select 1 from public.household_members o
                                       where o.household_id = m.household_id and o.user_id <> p_user)),
    'photos', (select count(*) from public.bottle_images i where i.created_by = p_user),
    'notes', (select count(*) from public.bottles b where b.notes_by = p_user),
    'wishes', (select count(*) from public.wishlist_items w where w.note_by = p_user),
    'pictures', (select count(*) from private.bottle_art_sources a where a.user_id = p_user),
    'files', (select count(*) from private.storage_deletions q where q.user_id = p_user));
  v_ready := cardinality(stuck) = 0
             and not exists (select 1 from jsonb_each(remaining) e where (e.value)::text::bigint <> 0);
  -- Only now, with nothing left in the way of the sign-in going: the reports about them that came in as feedback, other
  -- people's rows. Never a reason for a deletion to fail or to wait: whatever goes wrong is a warning, a row someone else
  -- is working on is skipped, and the daily purge takes what is left.
  if v_ready then
    begin
      perform private.drop_feedback_reports(p_user, 1000);
    exception when others then
      raise warning 'reports about a deleted account are left to the daily purge (%)', sqlstate;
    end;
  end if;
  return jsonb_build_object(
    'ready', v_ready,
    'started', true,
    'left', remaining,
    'stuck', to_jsonb(stuck));
end $$;

-- As 20270105000086, and then the feedback reports about people without an account. The same daily job runs it. Same
-- signature and grants.
create or replace function public.content_reports_purge() returns int
  language plpgsql security definer set search_path = '' as $$
declare n int; m int;
begin
  delete from private.content_reports c
   where c.handled_at < now() - interval '6 months' or c.created_at < now() - interval '12 months';
  get diagnostics n = row_count;
  delete from private.recommendation_sends s where s.created_at < now() - interval '7 days';
  -- last on purpose: this never waits for a row, so the rows locked above are never part of a circle
  m := private.drop_feedback_reports(null, null);
  return n + m;
end $$;

-- People who are already gone.
select private.drop_feedback_reports(null, null) as reports_about_deleted_accounts;
