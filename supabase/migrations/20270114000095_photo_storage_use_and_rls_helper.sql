-- Three items before launch, all additive. Release: docs/MIGRATIONS.md, "Release 0095" (§2p).
--
-- 1. public.rls_auto_enable(): Supabase's own helper behind the `ensure_rls` event trigger, which turns row-level
--    security on for every table created in schema public. It is not created by CELLR's migrations; hosted projects
--    have it, owned by the role that applies migrations, with EXECUTE granted to PUBLIC. A client role should not be
--    able to run a function of the platform's own, which the security advisor rightly flags: EXECUTE is taken from
--    PUBLIC, anon and authenticated. The event trigger keeps working: EXECUTE is not checked when an event trigger
--    fires. It is NOT dropped: that would remove the platform's safety net for new public tables.
--    A database without the function (a local or CI Postgres) skips this step.
-- 2. public.household_photo_use(p_household): how many bytes and files of a household's label photos are kept, for
--    the server's limit per household (packages/domain/src/image.ts, HOUSEHOLD_PHOTO_STORAGE). Read-only, for the
--    service role only, with a fixed (empty) search_path. It counts every object of the bucket bottle-images in the
--    household's own folder (`<household>/…`, where the server puts every label photo, thumbnail and texture), not
--    the paths in bottle_images: a member can delete or change those rows through the Data API, and a clean-up that
--    failed leaves files no row names. Both still take room, so both count. A size Storage did not record counts as 0.
--    How it stays quick: the folder is passed to the query as a literal prefix (`name like '<uuid>/%'`; a uuid holds
--    no wildcard), which Storage's own index on the object name for prefix searches (name_prefix_search, text_pattern_ops)
--    serves as a range: it reads the objects whose name starts with that household's folder, in any bucket, and
--    keeps those of bottle-images: about three per photo kept, never the whole bucket. The runbook checks the plan.
--    It runs with row_security = off: should its owner ever be subject to row-level security on storage.objects, it
--    raises instead of silently counting 0 (the server then logs it and lets the photo through).
-- 3. public.rate_events_purge(): deletes rate events older than 48 hours, once a day by pg_cron (job
--    rate-events-purge, issue #199). No limit looks back further than a day (the longest windows are a day:
--    content_report and the community review's daily limits; the app budgets an hour; the admin overview at most
--    86400 s; the PIN step-up 15 minutes; supabase/tests/99_photo_storage_use_and_rls_helper.test.sql pins this), so
--    48 hours leaves a day to spare. Until now old events of a person who did not come back stayed for ever:
--    private.consume_rate_limit deletes only the old events of the person and limit it is counting. It deletes in
--    batches of 10 000, oldest first along rate_events_at_idx (0080), at most 50 batches (500 000 events) a run; what
--    is left goes the next day. All batches of a run are ONE transaction (a function cannot commit): the bound is on
--    how much one run does, not on how long a lock lasts. Every event it deletes stays locked until the run ends; it
--    passes over events another transaction holds (SKIP LOCKED) and so never waits itself, but a counting call that
--    deletes the same person's old events of the same limit can wait for the run to end. Those are events older than
--    48 hours of a person who comes back after two days, a rare and short wait. For the service role and the job only.
--
-- The server of this release works without this migration (it then lets every photo through, as before), and the
-- server before it never calls the new functions. Every statement can run again.
--
-- Rollback (only if needed; the two functions and the job are the only objects created here):
--   select cron.unschedule('rate-events-purge') where exists (select 1 from cron.job where jobname = 'rate-events-purge');
--   drop function if exists public.rate_events_purge();
--   drop function if exists public.household_photo_use(uuid);
--   -- 1 is not rolled back: granting EXECUTE to client roles again has no use.
set local lock_timeout = '5s';

-- ---- 1. Supabase's RLS helper: no EXECUTE for client roles ---------------------------------------------------------
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;

-- ---- 2. A household's photo storage, for the server's limit ----------------------------------------------------------
-- The prefix is put into the statement as a literal (format %L), so that it is planned with the household's folder and
-- the prefix index can serve it; with a parameter the planner could not see the prefix.
create or replace function public.household_photo_use(p_household uuid)
  returns jsonb language plpgsql stable security definer
  set search_path = '' set row_security = off as $$
declare v jsonb;
begin
  if p_household is null then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  execute format(
    'select jsonb_build_object('
    '  ''bytes'', coalesce(sum(case when o.metadata->>''size'' ~ ''^[0-9]{1,15}$'''
    '                               then (o.metadata->>''size'')::bigint else 0 end), 0),'
    '  ''files'', count(*))'
    '  from storage.objects o'
    ' where o.name like %L and o.bucket_id = ''bottle-images''',
    p_household::text || '/%')
    into v;
  return v;
end $$;
comment on function public.household_photo_use(uuid) is
  'Bytes and files of a household''s label photos: every object of bottle-images in the household''s folder, for the server''s storage limit. Service role only, read-only.';
revoke all on function public.household_photo_use(uuid) from public, anon, authenticated;
grant execute on function public.household_photo_use(uuid) to service_role;

-- ---- 3. Old rate events, deleted once a day ---------------------------------------------------------------------------
-- Older than 48 hours, strictly: an event exactly 48 hours old stays until the next run. The cut-off is fixed once per
-- run. Each batch takes the oldest events by the index on at and deletes them by their key; SKIP LOCKED passes over
-- an event a counting call is deleting at the same moment (it goes anyway, or the next day). One transaction for the
-- whole run: see the header.
create or replace function public.rate_events_purge()
  returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_cutoff  timestamptz := now() - interval '48 hours';
  v_batch   constant int := 10000;
  v_rounds  constant int := 50;
  v_done    int;
  v_deleted bigint := 0;
  v_round   int := 0;
begin
  loop
    exit when v_round >= v_rounds;
    v_round := v_round + 1;
    delete from private.rate_events e
     where e.id in (select r.id from private.rate_events r
                     where r.at < v_cutoff
                     order by r.at
                     limit v_batch
                     for update skip locked);
    get diagnostics v_done = row_count;
    v_deleted := v_deleted + v_done;
    exit when v_done < v_batch;
  end loop;
  return jsonb_build_object(
    'deleted', v_deleted,
    'more', exists (select 1 from private.rate_events r where r.at < v_cutoff));
end $$;
comment on function public.rate_events_purge() is
  'Deletes rate events older than 48 hours, at most 500 000 a run in batches of 10 000, all in one transaction (job rate-events-purge). Service role and the job only.';
revoke all on function public.rate_events_purge() from public, anon, authenticated;
grant execute on function public.rate_events_purge() to service_role;

-- Every day at 03:27 UTC. On Supabase pg_cron is available and this creates (or keeps) the job; elsewhere (plain
-- Postgres in tests and CI) it is skipped with a warning. The limits do not need the job: an old event is never
-- counted again. What the privacy policy says about how long they stay does.
-- Verify after running: select jobname, schedule, active from cron.job where jobname = 'rate-events-purge';
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('rate-events-purge', '27 3 * * *', 'select public.rate_events_purge()');
  else
    raise warning 'pg_cron is not available: old rate events are not deleted. Schedule public.rate_events_purge() daily (docs/MIGRATIONS.md, "Release 0095").';
  end if;
exception when others then
  raise warning 'could not schedule the rate events purge (%): schedule public.rate_events_purge() daily by hand (docs/MIGRATIONS.md, "Release 0095").', sqlerrm;
end $$;
