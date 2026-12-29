begin;
-- 20270114000095: (1) Supabase's RLS helper loses EXECUTE for client roles and its event trigger still turns RLS on
-- for a new public table; (2) household_photo_use counts a household's label photos, for the service role only;
-- (3) rate_events_purge deletes rate events older than 48 hours, for the service role and the job only; (4) no rate
-- limit looks back further than a day, which the 48 hours rest on.

-- ---- 1. the helper, as hosted projects have it --------------------------------------------------------------------
-- A local or CI Postgres has neither the helper nor its trigger: build an equivalent of what hosted projects have (a
-- function owned by the migration role, the event trigger on ddl_command_end). Where they exist already (a real
-- Supabase stack), they are used as they are. Either way the starting rights are set here as hosted projects have them
-- (EXECUTE for PUBLIC, anon and authenticated): the migration already ran before this file, and this test must not
-- depend on what that left. All of it is rolled back.
select test.su();
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is null then
    create function public.rls_auto_enable() returns event_trigger
      language plpgsql security definer set search_path = pg_catalog as $f$
    declare cmd record;
    begin
      for cmd in
        select * from pg_event_trigger_ddl_commands()
         where command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
           and object_type in ('table', 'partitioned table')
      loop
        if cmd.schema_name = 'public' then
          execute format('alter table if exists %s enable row level security', cmd.object_identity);
          raise log 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
        end if;
      end loop;
    end $f$;
  end if;
  grant execute on function public.rls_auto_enable() to public, anon, authenticated;
  if not exists (select 1 from pg_event_trigger where evtfoid = 'public.rls_auto_enable()'::regprocedure) then
    create event trigger ensure_rls on ddl_command_end
      when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      execute function public.rls_auto_enable();
  end if;
end $$;

do $$
begin
  perform test.rec('before 0095 runs here: anon and authenticated may execute the helper (as on hosted projects)',
    has_function_privilege('anon', 'public.rls_auto_enable()', 'execute')
    and has_function_privilege('authenticated', 'public.rls_auto_enable()', 'execute'));
end $$;

-- the migration, exactly as shipped (it ran before this file too, when the helper was not there yet)
\ir ../migrations/20270114000095_photo_storage_use_and_rls_helper.sql

do $$
declare err text;
begin
  perform test.rec('after: anon, authenticated and PUBLIC may no longer execute it',
    not has_function_privilege('anon', 'public.rls_auto_enable()', 'execute')
    and not has_function_privilege('authenticated', 'public.rls_auto_enable()', 'execute')
    and not exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                     where p.oid = 'public.rls_auto_enable()'::regprocedure
                       and a.grantee = 0 and a.privilege_type = 'EXECUTE'));
  perform test.as_anon();
  err := test.error_of('do $d$ begin perform public.rls_auto_enable(); end $d$');
  perform test.su();
  perform test.rec('...so anon calling it is refused for want of the right (42501)', err like '42501:%');
  perform test.as_user(1);
  err := test.error_of('do $d$ begin perform public.rls_auto_enable(); end $d$');
  perform test.su();
  perform test.rec('...and so is a signed-in person', err like '42501:%');
  perform test.rec('the helper itself is still there (not dropped)',
    to_regprocedure('public.rls_auto_enable()') is not null);
end $$;

-- a table created afterwards by the role that applies migrations still gets RLS from the event trigger
create table public.t95_after_revoke (id int);
create table public.t95_as_select as select 1 as id;
do $$
begin
  perform test.rec('a public table created after the revoke has RLS switched on by the event trigger',
    (select relrowsecurity from pg_class where oid = 'public.t95_after_revoke'::regclass));
  perform test.rec('...also one made with CREATE TABLE AS',
    (select relrowsecurity from pg_class where oid = 'public.t95_as_select'::regclass));
  perform test.rec('the event trigger is enabled',
    exists (select 1 from pg_event_trigger
             where evtfoid = 'public.rls_auto_enable()'::regprocedure and evtenabled <> 'D'));
end $$;


-- ---- 2. household_photo_use ---------------------------------------------------------------------------------------
do $$
declare h1 uuid; h2 uuid; h3 uuid; j jsonb; err text;
begin
  perform test.mk_users(3);
  perform test.as_user(1); h1 := public.create_household('One');
  perform test.as_user(2); h2 := public.create_household('Two');
  perform test.as_user(3); h3 := public.create_household('Three');
  perform test.su();

  -- rows do not decide: household Two has a row whose file is gone, household Three a file whose row was deleted
  insert into public.bottle_images (household_id, side, original_path) values (h1, 'front', h1 || '/a/photo.jpg');
  insert into public.bottle_images (household_id, side, original_path) values (h2, 'front', h2 || '/c/photo.jpg');
  insert into storage.objects (bucket_id, name, metadata) values
    ('bottle-images', h1 || '/a/photo.jpg', '{"size": 1000000}'),
    ('bottle-images', h1 || '/a/thumb.jpg', '{"size": 30000}'),
    ('bottle-images', h1 || '/a/texture-1.jpg', '{"size": 200000}'),
    -- a texture replaced whose clean-up failed: no row names it, and it still takes room
    ('bottle-images', h1 || '/a/texture-0.jpg', '{"size": 5000000}'),
    ('bottle-images', h1 || '/b/photo.jpg', '{"size": "not a number"}'),
    -- the same name in another bucket, and a name that only starts like the folder: not counted
    ('tasting-images', h1 || '/a/photo.jpg', '{"size": 7000000}'),
    ('bottle-images', h1 || '-not-the-folder/photo.jpg', '{"size": 9000000}'),
    ('bottle-images', h3 || '/d/photo.jpg', '{"size": 400}');

  perform test.as_service();
  j := public.household_photo_use(h1);
  perform test.rec('the service role reads every file of the household''s folder in bottle-images, also one no row names; a size Storage did not record counts as 0',
    j = '{"bytes": 6230000, "files": 5}'::jsonb);
  perform test.rec('...a row without its file counts nothing, a file without its row counts',
    public.household_photo_use(h2) = '{"bytes": 0, "files": 0}'::jsonb
    and public.household_photo_use(h3) = '{"bytes": 400, "files": 1}'::jsonb);
  perform test.rec('...an unknown household reads zero, and the same again changes nothing',
    public.household_photo_use(gen_random_uuid()) = '{"bytes": 0, "files": 0}'::jsonb
    and public.household_photo_use(h1) = j);
  err := test.error_of('select public.household_photo_use(null)');
  perform test.su();
  perform test.rec('...and no household at all is refused (22023)', err like '22023:%');

  perform test.as_user(1);
  err := test.error_of(format('select public.household_photo_use(%L)', h1));
  perform test.su();
  perform test.rec('a person may not call it, not even for their own household (42501)', err like '42501:%');
  perform test.as_anon();
  err := test.error_of(format('select public.household_photo_use(%L)', h1));
  perform test.su();
  perform test.rec('...nor anon', err like '42501:%');
  perform test.rec('it is read-only (stable), runs as its owner with an empty search_path and row security off',
    (select provolatile = 's' and prosecdef
            and proconfig @> array['search_path=""', 'row_security=off']
       from pg_proc where oid = 'public.household_photo_use(uuid)'::regprocedure));
end $$;

-- The folder's prefix is a range of an index on the object name: the NAME range must be in an Index Cond
-- (name ~>=~ … AND name ~<~ … on a text_pattern_ops index, or name >= … AND name < … on an index in collation "C").
-- A plan with the name only under "Filter:" reads the whole bucket. Two checks, with sequential scans off:
--   1. what the name index CAN do: the same count without the bucket condition must have the name in an Index Cond
--      (no other index can serve it, so a missing or unusable name index shows here, whatever the table's size);
--   2. what the planner CHOOSES with a real choice: 6 000 objects in 200 household folders (2 000 in another bucket),
--      analysed, then the function's own query. On a near-empty table every index costs the same and the planner may
--      take the (bucket_id, name) index with only bucket_id in its condition, which says nothing. Where this role may
--      not analyse storage.objects (the statistics do not show the rows), check 2 is skipped with a notice.
-- Storage has the prefix index (name_prefix_search, text_pattern_ops); the plain-Postgres shim does not, so one is made
-- here when no index starts with the name in a form a prefix can use. All rolled back. On failure the plan is in the
-- test's own text (CI shows only that).
do $$
declare
  prefix text := gen_random_uuid()::text || '/%';
  plan text; line text; ok boolean; analysed boolean;
begin
  perform test.su();
  if not exists (select 1 from pg_indexes where schemaname = 'storage' and tablename = 'objects'
                  and indexdef ~ 'USING btree \(name (text_pattern_ops|COLLATE "C")') then
    create index t95_name_prefix on storage.objects (name text_pattern_ops);
  end if;
  set local enable_seqscan = off;

  plan := ''; ok := false;
  for line in execute format('explain select count(*) from storage.objects o where o.name like %L', prefix) loop
    plan := plan || line || ' | ';
    if line ~ 'Index Cond:.*\m(o\.)?name (~>=~|>=) ' then ok := true; end if;
  end loop;
  ok := ok and plan !~* 'seq scan';
  perform test.rec('an index on the object name can serve a folder prefix as a range (name in the Index Cond)'
      || case when ok then '' else ' — plan: ' || plan end, ok);

  insert into storage.objects (bucket_id, name, metadata)
  select case when f % 3 = 0 then 'tasting-images' else 'bottle-images' end,
         h.id::text || '/' || gen_random_uuid()::text || '/photo-' || f || '.jpg',
         jsonb_build_object('size', 1000 + f)
    from (select gen_random_uuid() as id from generate_series(1, 200)) h, generate_series(1, 30) f;
  analyze storage.objects;
  analysed := (select reltuples >= 6000 from pg_class where oid = 'storage.objects'::regclass);
  if not analysed then
    raise notice 'skipped the planner-choice check of the folder count: this role may not analyse storage.objects';
  else
    plan := ''; ok := false;
    for line in execute format(
      'explain select count(*) from storage.objects o where o.name like %L and o.bucket_id = ''bottle-images''', prefix)
    loop
      plan := plan || line || ' | ';
      if line ~ 'Index Cond:.*\m(o\.)?name (~>=~|>=) ' then ok := true; end if;
    end loop;
    ok := ok and plan !~* 'seq scan';
    perform test.rec('with 6 000 objects to choose from, the count of a folder is an index range of the object names, '
        || 'not a read of the bucket' || case when ok then '' else ' — plan: ' || plan end, ok);
  end if;
  reset enable_seqscan;
end $$;

-- Row security never makes the count silently 0: an owner subject to it gets an error, which the server logs. Needs a
-- role made here; where this database does not allow that, it is skipped with a notice.
do $$
declare err text; ready boolean := false; owner_was name;
begin
  perform test.su();
  select pg_get_userbyid(proowner) into owner_was
    from pg_proc where oid = 'public.household_photo_use(uuid)'::regprocedure;
  begin
    create role t95_owner nologin nobypassrls;
    grant usage on schema storage to t95_owner;
    grant select on storage.objects to t95_owner;
    alter function public.household_photo_use(uuid) owner to t95_owner;
    ready := true;
  exception when others then
    raise notice 'skipped the row-security check of household_photo_use here: %', sqlerrm;
  end;
  if ready then
    perform test.as_service();
    err := test.error_of(format('select public.household_photo_use(%L)', gen_random_uuid()));
    perform test.su();
    perform test.rec('an owner under row-level security on storage.objects gets an error (42501), never a silent 0',
      (select relrowsecurity from pg_class where oid = 'storage.objects'::regclass) and err like '42501:%');
    execute format('alter function public.household_photo_use(uuid) owner to %I', owner_was);
  end if;
end $$;

-- ---- 3. rate_events_purge ----------------------------------------------------------------------------------------
do $$
declare u uuid; j jsonb; err text; kept int;
begin
  perform test.su();
  select id into u from auth.users order by created_at limit 1;

  -- an empty table: nothing to do, nothing left
  delete from private.rate_events;
  perform test.as_service();
  j := public.rate_events_purge();
  perform test.su();
  perform test.rec('on an empty table it deletes nothing and reports nothing left',
    j = '{"deleted": 0, "more": false}'::jsonb);

  -- the border: now() is fixed in this transaction, so "exactly 48 hours" is exact
  insert into private.rate_events (user_id, bucket, at) values
    (u, 't95:border',  now() - interval '48 hours'),
    (u, 't95:younger', now() - interval '47 hours 59 minutes 59 seconds'),
    (u, 't95:day',     now() - interval '1 day'),
    (u, 't95:now',     now()),
    (u, 't95:older',   now() - interval '48 hours 1 second'),
    (u, 't95:month',   now() - interval '30 days');
  -- more than one batch of old events
  insert into private.rate_events (user_id, bucket, at)
    select u, 't95:many', now() - interval '3 days' - make_interval(secs => g) from generate_series(1, 10001) g;

  perform test.as_service();
  j := public.rate_events_purge();
  perform test.su();
  perform test.rec('the service role runs it: every event older than 48 hours goes, over more than one batch',
    j = '{"deleted": 10003, "more": false}'::jsonb
    and not exists (select 1 from private.rate_events where at < now() - interval '48 hours'));
  select count(*) into kept from private.rate_events where bucket like 't95:%';
  perform test.rec('...one exactly 48 hours old stays, and so do younger ones (a day old, a second younger, now)',
    kept = 4
    and exists (select 1 from private.rate_events where bucket = 't95:border')
    and exists (select 1 from private.rate_events where bucket = 't95:younger')
    and exists (select 1 from private.rate_events where bucket = 't95:day')
    and exists (select 1 from private.rate_events where bucket = 't95:now'));

  perform test.as_service();
  j := public.rate_events_purge();
  perform test.su();
  select count(*) into kept from private.rate_events where bucket like 't95:%';
  perform test.rec('a second run deletes nothing more', j = '{"deleted": 0, "more": false}'::jsonb and kept = 4);

  perform test.as_user(1);
  err := test.error_of('select public.rate_events_purge()');
  perform test.su();
  perform test.rec('a person may not call it (42501)', err like '42501:%');
  perform test.as_anon();
  err := test.error_of('select public.rate_events_purge()');
  perform test.su();
  perform test.rec('...nor anon', err like '42501:%');
  perform test.rec('...nor PUBLIC: only the service role (and the job, which runs as the owner) has the right',
    not exists (select 1 from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
                 where p.oid = 'public.rate_events_purge()'::regprocedure
                   and (a.grantee = 0 or a.grantee in (select oid from pg_roles where rolname in ('anon', 'authenticated')))
                   and a.privilege_type = 'EXECUTE')
    and has_function_privilege('service_role', 'public.rate_events_purge()', 'execute'));
  perform test.rec('it runs as its owner with an empty search_path',
    (select prosecdef and proconfig = array['search_path=""']
       from pg_proc where oid = 'public.rate_events_purge()'::regprocedure));
  -- where pg_cron is there (a Supabase stack), the job is scheduled daily; plain Postgres skips it with a warning
  if to_regclass('cron.job') is not null then
    perform test.rec('the job rate-events-purge runs it every day',
      exists (select 1 from cron.job where jobname = 'rate-events-purge' and schedule = '27 3 * * *'
                and command = 'select public.rate_events_purge()' and active));
  end if;
end $$;


-- ---- 4. no limit looks back further than a day (what the 48 hours of rate_events_purge rest on) ------------------
-- Every literal window of private.consume_rate_limit in the database's functions, and every app budget. A later limit
-- with a longer window fails here: then the purge's 48 hours must grow with it first.
do $$
declare longest interval; literal int; every int; app_max int; err text;
begin
  perform test.su();
  select max(m[1]::interval), count(*) into longest, literal
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
         regexp_matches(p.prosrc, 'consume_rate_limit\(\s*[^;]*?interval\s+''([^'']+)''', 'g') m
   where n.nspname in ('public', 'private');
  select count(*) into every
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace,
         regexp_matches(p.prosrc, 'consume_rate_limit\(', 'g') m
   where n.nspname in ('public', 'private');
  select max(window_seconds) into app_max from private.app_rate_limits();
  perform test.rec('the longest literal window of a rate limit is a day',
    literal > 0 and longest = interval '1 day');
  perform test.rec('...the only window that is not a literal is the app budgets'', and none of those is longer than a day',
    every - literal = 1
    and position('consume_rate_limit(' in (select prosrc from pg_proc
                   where oid = 'public.consume_app_rate_limit(uuid, text, integer)'::regprocedure)) > 0
    and app_max <= 86400);
  perform test.as_service();
  err := test.error_of('select * from public.admin_rate_limit_usage(86401)');
  perform test.su();
  perform test.rec('...and the admin overview of the limits looks back at most a day (22023 beyond)',
    err like '22023:%');
end $$;

rollback;
