-- A report about someone goes within about a day after their account does, also when it came in as feedback. EXPAND: one
-- index, two private functions, and one existing function replaced with the same name, arguments and kind of answer:
-- public.content_reports_purge (0086). No function of 0085 changes, and neither does the server, which works on both
-- sides of it. A release of its own, after 0085, 0086 and 0087 (docs/MIGRATIONS.md, "Release 0088").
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
-- When: only once there is no auth.users row for that id any more, whatever deleted it. The daily purge
-- (content-reports-purge) does it, so it must really be scheduled, and this file runs it once for people who are already
-- gone. Not while an account is being deleted: until the sign-in is gone the deletion can still fail (Auth refuses, does
-- not answer, the request dies), and someone who keeps their account would have lost the reports about them. And there
-- is no trigger or foreign key on purpose: two people who reported each other and delete their accounts at once would
-- then wait for each other's rows.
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

-- The few rows that can be a report, so that the purge does not read all feedback.
create index beta_feedback_reports_idx on public.beta_feedback (id) where location in ('report: photo', 'report: tasting');

-- Deletes reports that came in as feedback about people who have no account (any more), at most p_limit (null: all), and
-- answers how many. It never waits for a row: one that is locked is skipped, and is there for the next run.
create function private.purge_feedback_reports(p_limit int) returns int
  language plpgsql volatile security definer set search_path = '' as $$
declare ids uuid[];
begin
  select coalesce(array_agg(s.id), '{}') into ids
    from (select f.id from public.beta_feedback f
           where f.location in ('report: photo', 'report: tasting')
             and private.feedback_report_author(f) is not null
             and not exists (select 1 from auth.users u where u.id = private.feedback_report_author(f))
           order by f.id limit p_limit for update of f skip locked) s;
  delete from public.beta_feedback f where f.id = any (ids);
  return cardinality(ids);
end $$;

revoke all on function private.feedback_report_author(public.beta_feedback), private.purge_feedback_reports(int)
  from public, anon, authenticated, service_role;

-- As 20270105000086, and then the feedback reports about people without an account, at most 1000 a run. The same daily
-- job runs it. Same signature and grants.
create or replace function public.content_reports_purge() returns int
  language plpgsql security definer set search_path = '' as $$
declare n int; m int;
begin
  delete from private.content_reports c
   where c.handled_at < now() - interval '6 months' or c.created_at < now() - interval '12 months';
  get diagnostics n = row_count;
  delete from private.recommendation_sends s where s.created_at < now() - interval '7 days';
  -- last on purpose: this never waits for a row, so the rows locked above are never part of a circle
  m := private.purge_feedback_reports(1000);
  return n + m;
end $$;

-- People who are already gone.
select private.purge_feedback_reports(null) as reports_about_deleted_accounts;
