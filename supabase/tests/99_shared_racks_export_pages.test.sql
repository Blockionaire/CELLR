-- Shared racks (0066): the person's own export has NO LIMIT OF LINES (owner decision 2026-12-07, ADR-010 §15.5).
-- 60,000 lines of Ann's, between 20,000 that are only Bob's, read through public.my_shared_rack_history page by page:
-- every one of hers exactly once, in the order written, none of his, never more than 1000 in a page; the operator's
-- break-glass export has the same lines in one value.
-- People: 1 Ann, 2 Bob.
begin;

create function test.xp_count(q text) returns bigint language plpgsql security definer as $$
declare n bigint;
begin
  execute 'select count(*) from (' || q || ') s' into n;
  return n;
end $$;
grant execute on all functions in schema test to public;

do $$
declare
  r uuid; inv uuid; t0 timestamptz := date_trunc('minute', now()) - interval '2 days';
  hist jsonb; pages int := 0; biggest int := 0; cur uuid; pg jsonb; started timestamptz; ms numeric; served int; refused text;
begin
  perform test.mk_users(2);
  perform test.as_user(1); perform public.create_household('Ann home');
  update public.profiles set display_name = 'Ann' where id = auth.uid();
  perform test.as_user(2); perform public.create_household('Bob home');
  update public.profiles set display_name = 'Bob' where id = auth.uid();
  perform test.as_user(1);
  r := (public.shared_rack_create('Long rack', 'rack', 'rack_classic', 'depth', 4::smallint, 4::smallint, 1::smallint, null) ->> 'rack_id')::uuid;
  inv := (public.shared_rack_invite(r, test.uid(2)) ->> 'invitation_id')::uuid;
  perform test.as_user(2);
  perform test.rec('setup: Bob joins Ann''s rack', public.shared_rack_respond_invitation(inv, true) ->> 'outcome' = 'accepted');

  -- 80,000 lines, as years of moving bottles would write them (appending is all the table allows; no line is changed):
  -- i % 4 = 0  Bob's own move              (not Ann's)
  -- i % 4 = 1  Ann moves her own bottle    (actor AND owner: one line, not two)
  -- i % 4 = 2  Bob moves Ann's bottle      (owner)
  -- i % 4 = 3  Bob removes Ann's bottle... (subject)
  perform test.su();
  insert into private.shared_rack_events
    (rack_id, event_type, occurred_at, actor_id, actor_name, owner_id, owner_name, subject_id, subject_name,
     from_row, from_col, from_index, to_row, to_col, to_index)
  select r, 'bottle_moved', t0 + make_interval(secs => i),
         case when i % 4 = 1 then test.uid(1) else test.uid(2) end,
         case when i % 4 = 1 then 'Ann' else 'Bob' end,
         case when i % 4 in (1, 2) then test.uid(1) else test.uid(2) end,
         case when i % 4 in (1, 2) then 'Ann' else 'Bob' end,
         case when i % 4 = 3 then test.uid(1) end,
         case when i % 4 = 3 then 'Ann' end,
         1, 1, 1, 1, 2, 1
    from generate_series(1, 80000) i;
  perform test.rec('setup: 60,000 lines name Ann, 20,000 only Bob',
    test.xp_count(format('select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id) and event_type = ''bottle_moved''', test.uid(1))) = 60000
    and test.xp_count(format('select 1 from private.shared_rack_events where %L not in (actor_id, owner_id, coalesce(subject_id, %L)) and event_type = ''bottle_moved''', test.uid(1), test.uid(2))) = 20000);

  perform test.as_user(1);
  -- the pages as the app reads them: the cursor is the last line's id, until a page comes back short
  started := clock_timestamp();
  hist := '[]';
  loop
    select coalesce(jsonb_agg(h.line order by h.n), '[]'), (array_agg(h.id order by h.n desc))[1]
      into pg, cur
      from public.my_shared_rack_history(cur, 1000) with ordinality h(id, line, n);
    exit when jsonb_array_length(pg) = 0;
    pages := pages + 1;
    biggest := greatest(biggest, jsonb_array_length(pg));
    hist := hist || pg;
    exit when jsonb_array_length(pg) < 1000;
  end loop;
  ms := extract(epoch from clock_timestamp() - started) * 1000;
  raise notice 'DBG 60,000+ lines in % pages, % ms (information only, not a pass or a fail)', pages, round(ms);
  perform test.rec('Ann''s history: every line of hers (60,000 moves and her joining and making the rack), none missing',
    jsonb_array_length(hist) = test.xp_count(format('select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id)', test.uid(1)))
    and (select count(*) from jsonb_array_elements(hist) e where e ->> 'type' = 'bottle_moved') = 60000);
  perform test.rec('...each exactly once, in the order written (the moments strictly rise)',
    (select count(distinct e ->> 'occurred_at') from jsonb_array_elements(hist) e where e ->> 'type' = 'bottle_moved') = 60000
    and (select bool_and(ok) from (
           select (e ->> 'occurred_at')::timestamptz > lag((e ->> 'occurred_at')::timestamptz) over (order by n) as ok
             from jsonb_array_elements(hist) with ordinality x(e, n) where e ->> 'type' = 'bottle_moved') s
          where ok is not null));
  perform test.rec('...what she was in each: 20,000 actor and owner, 20,000 owner only, 20,000 subject only',
    (select count(*) from jsonb_array_elements(hist) e where (e ->> 'as_actor')::boolean and (e ->> 'as_owner')::boolean and not (e ->> 'as_subject')::boolean and e ->> 'type' = 'bottle_moved') = 20000
    and (select count(*) from jsonb_array_elements(hist) e where not (e ->> 'as_actor')::boolean and (e ->> 'as_owner')::boolean) = 20000
    and (select count(*) from jsonb_array_elements(hist) e where not (e ->> 'as_actor')::boolean and (e ->> 'as_subject')::boolean) = 20000);
  perform test.rec('...and nobody else in it: not Bob''s id, not his name, not the rack''s order numbers',
    position(test.uid(2)::text in hist::text) = 0 and hist::text !~ 'Bob' and hist::text !~ '"seq"');
  perform test.rec('...in 61 pages, none bigger than 1000, however many lines are asked for',
    pages = 61 and biggest = 1000
    and test.count_of('select 1 from public.my_shared_rack_history(null, 1000000)') = 1000
    and test.count_of('select 1 from public.my_shared_rack_history(null, null)') = 1000);
  perform test.rec('...and the same with a page of 999 (no line skipped or repeated at a page''s edge)',
    test.my_history(999) = hist);

  perform test.su();
  perform test.rec('the operator''s break-glass export (a person who cannot sign in): the same 60,000 and more, in one value',
    private.shared_rack_export(test.uid(1)) -> 'history' = hist);
  -- each page is planned with its own person, cursor and size: a plan kept for any of them read the whole table for
  -- every page when the statistics did not fit (the real Supabase stack, CI 2026-12-07; ADR-010 §15.5)
  perform test.rec('the paging function plans every page with its own values (plan_cache_mode = force_custom_plan)',
    (select 'plan_cache_mode=force_custom_plan' = any(p.proconfig) from pg_proc p
      where p.oid = 'private.shared_rack_history_page(uuid, uuid, integer)'::regprocedure));
  -- EVERY PAGE COUNTS (review run 13): a flood of direct calls through the data API is refused at 1000 pages an hour,
  -- the export above and these calls included; refused before anything is read; per person
  perform test.as_user(1);
  served := 0;
  loop
    begin
      perform 1 from public.my_shared_rack_history(null, 1);
      served := served + 1;
    exception when sqlstate '54000' then
      refused := sqlerrm;
    end;
    exit when refused is not null or served > 2000;
  end loop;
  perform test.su();
  perform test.rec('a flood of direct calls is refused once 1000 pages were served in the hour (the export''s 61 among them)',
    refused = 'rate_limited' and served between 1 and 1000 - 61
    and test.xp_count(format('select 1 from private.rate_events where user_id = %L and bucket = ''export_history_page''', test.uid(1))) = 1000);
  perform test.as_user(1);
  perform test.rec('...and stays refused, with no page read', test.denied('select * from public.my_shared_rack_history(null, 1000)'));
  perform test.as_user(2);
  perform test.rec('...for her only: Bob still gets his pages', test.count_of('select 1 from public.my_shared_rack_history(null, 1000)') > 0);
  perform test.su();
  perform test.rec('the page function counts, so it is volatile: the data API never runs it in a read-only GET',
    (select p.provolatile = 'v' from pg_proc p where p.oid = 'public.my_shared_rack_history(uuid, integer)'::regprocedure));
  perform test.as_anon();
  perform test.rec('anon gets no page', test.denied('select * from public.my_shared_rack_history()'));
end $$;
rollback;
