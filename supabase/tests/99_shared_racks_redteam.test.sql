-- Shared racks (0066), red team: an independent QA pass (agent E) over every public function as a stranger, as the
-- member of another rack, as someone without a household, as anon and the service role; direct access to the private
-- tables; forged bottles; the projection; a revoked member; the history under the table owner; an account deleted;
-- and the history replayed against the occupancy at the end. Two-session races are in scripts/db-shared-racks-*.sh.
-- Known gaps it does NOT assert (handed over as reproductions): a non-member's identity as the actor of a line of
-- history written from the owner's household; the history filter by a foreign bottle id.
begin;

create schema qa;
grant usage on schema qa to public;
create table qa.ids (k text primary key, v uuid not null);
grant select on qa.ids to public;
create table qa.snaps (tag text primary key, v text);
grant all on qa.snaps to public;

create function qa.id(p text) returns uuid language sql stable as $$ select v from qa.ids where k = p $$;
create function qa.h(i int) returns uuid language sql stable as $$ select qa.id('h' || i) $$;
create function qa.loc(i int) returns uuid language sql stable as $$ select qa.id('loc' || i) $$;
create function qa.b(i int) returns uuid language sql stable as $$ select qa.id('b' || i) $$;
create function qa.u(i int) returns uuid language sql stable as $$ select qa.id('u' || i) $$;
create function qa.img(i int) returns uuid language sql stable as $$ select qa.id('img' || i) $$;
grant execute on all functions in schema qa to public;

-- run a query as the current role; true when it yields nothing (no rows, or a single 0 / null / false / [] / {})
create function qa.empty(q text) returns boolean language plpgsql as $$
declare r text;
begin
  execute format('select (x)::text from (%s) as t(x) limit 1', q) into r;
  return r is null or r in ('0', 'false', '[]', '{}', '');
exception when others then
  -- refused counts as "nothing seen"; the error text is printed so a leak through the message is noticed
  raise notice 'INFO refused: % (%)', sqlerrm, sqlstate;
  return true;
end $$;
create function qa.zero(n text, q text) returns void language plpgsql as $$
begin perform test.rec(n, qa.empty(q)); end $$;
create function qa.refused(n text, q text) returns void language plpgsql as $$
begin perform test.rec(n, test.denied(q)); end $$;
-- snapshots are taken and compared as the superuser, whatever role the caller is
create function qa.snap(p_tag text, q text) returns void language plpgsql security definer as $$
declare r text;
begin
  execute format('select coalesce(json_agg(t)::text, %L) from (%s) t', '[]', q) into r;
  delete from qa.snaps s where s.tag = p_tag;
  insert into qa.snaps values (p_tag, r);
end $$;
create function qa.same(n text, tag text, q text) returns void language plpgsql security definer as $$
declare r text;
begin
  execute format('select coalesce(json_agg(t)::text, %L) from (%s) t', '[]', q) into r;
  perform test.rec(n, r = (select v from qa.snaps s where s.tag = qa.same.tag));
end $$;
grant execute on all functions in schema qa to public;

do $$
declare n constant int := 5; h uuid; c uuid; l uuid; b uuid; u uuid; img uuid; cp uuid; cw uuid; v uuid; code text;
begin
  perform test.mk_users(7);
  perform test.as_service();
  insert into public.producers (name, status, origin) values ('QA Producer', 'canonical', 'verified') returning id into cp;
  insert into public.wines (producer_id, name, wine_type, status, origin)
    values (cp, 'QA Wine', 'red', 'canonical', 'verified') returning id into cw;
  insert into public.wine_vintages (wine_id, year) values (cw, 2019) returning id into v;
  for i in 1..n loop
    perform test.as_user(i);
    update public.profiles set display_name = 'Person ' || i where id = auth.uid();   -- (a name the history snapshots)
    h := public.create_household('House ' || i);
    insert into public.cellars (household_id, name) values (h, 'Cellar ' || i) returning id into c;
    insert into public.cellar_locations (cellar_id, household_id, label, grid_rows, grid_cols)
      values (c, h, 'Private ' || i, 3, 4) returning id into l;
    insert into public.bottle_images (household_id, side, original_path, web_path, width, height, source)
      values (h, 'front', h || '/labels/orig-' || i || '.jpg', h || '/labels/web-' || i || '.jpg', 600, 800, 'user_upload')
      returning id into img;
    insert into public.bottles (household_id, vintage_id, location_id, loc_row, loc_col, purchase_price_cents,
                                currency, purchased_from, notes, front_image_id)
      values (h, v, l, 1, 1, 10000 + i, 'EUR', 'Secret shop ' || i, 'private note ' || i, img) returning id into b;
    insert into public.bottles (household_id, vintage_id, notes) values (h, v, 'unplaced note ' || i) returning id into u;
    perform test.su();
    insert into qa.ids values ('h' || i, h), ('loc' || i, l), ('b' || i, b), ('u' || i, u), ('img' || i, img);
    if i = 1 then
      perform test.as_user(1); code := public.create_invite(h);
      perform test.as_user(6); perform public.join_household(code);
    end if;
  end loop;
  perform test.su();
  insert into qa.ids values ('vintage', v);
end $$;

-- Baseline (must PASS before any shared-rack code exists; if it does not, the harness is wrong, not the product):
select test.as_user(2);
select qa.zero('baseline: user 2 sees no bottle of household 1', format($q$select count(*) from public.bottles where household_id = %L$q$, qa.h(1)));
select qa.zero('baseline: user 2 sees no place of household 1', format($q$select count(*) from public.cellar_locations where household_id = %L$q$, qa.h(1)));
select qa.zero('baseline: user 2 sees no image row of household 1', format($q$select count(*) from public.bottle_images where household_id = %L$q$, qa.h(1)));
select qa.refused('baseline: user 2 cannot put their bottle into household 1''s place',
  format($q$update public.bottles set location_id = %L, loc_row = 2, loc_col = 2 where id = %L$q$, qa.loc(1), qa.b(2)));
select test.as_user(6);
select test.rec('baseline: user 6 (household mate of 1) sees household 1''s bottles',
  not qa.empty(format($q$select count(*) from public.bottles where household_id = %L$q$, qa.h(1))));
select test.su();

-- QA attack file for Shared Racks (de6a7ec), single session. Included by run.sh after harness.sql.
-- Rack R of user 1 (owner) with user 2 (member); rack R2 of user 3; user 4 a stranger; user 6 = household mate of
-- user 1 (NOT a rack member); user 7 no household.
create table qa.r (k text primary key, v text);
grant all on qa.r to public;
create function qa.rk(p text) returns text language sql stable as $$ select v from qa.r where k = p $$;
create function qa.ru(p text) returns uuid language sql stable as $$ select v::uuid from qa.r where k = p $$;
grant execute on all functions in schema qa to public;

do $$
declare j jsonb; inv uuid; r uuid; r2 uuid;
begin
  perform test.as_user(1);
  j := public.shared_rack_create('Garage rack', 'rack', 'rack_classic', 'depth', 3::smallint, 4::smallint, 1::smallint, '{"v":1}');
  r := (j ->> 'rack_id')::uuid;
  j := public.shared_rack_invite(r, test.uid(2)); inv := (j ->> 'invitation_id')::uuid;
  perform test.as_user(2);
  j := public.shared_rack_respond_invitation(inv, true);
  perform test.su(); insert into qa.r values ('inv', inv::text);
  perform test.as_user(3);
  r2 := (public.shared_rack_create('Other', 'rack', 'rack_classic', 'depth', 2::smallint, 2::smallint, 1::smallint, '{"v":1}') ->> 'rack_id')::uuid;
  perform test.as_user(1);
  j := public.shared_rack_place(r, qa.b(1), 1::smallint, 1::smallint, 1::smallint);
  perform test.su(); insert into qa.r values ('p1', j ->> 'placement_id');
  perform test.as_user(2);
  j := public.shared_rack_place(r, qa.b(2), 1::smallint, 2::smallint, 1::smallint);
  perform test.su(); insert into qa.r values ('p2', j ->> 'placement_id'), ('R', r::text), ('R2', r2::text);
  perform test.as_user(3);
  j := public.shared_rack_place(r2, qa.b(3), 1::smallint, 1::smallint, 1::smallint);
  perform test.su(); insert into qa.r values ('p3', j ->> 'placement_id');
end $$;
select test.rec('setup: two placements in R, one in R2', (select count(*) from private.shared_rack_placements) = 3);

-- ---- A. every function as a stranger (4), as the member of another rack (3), as no-household (7) -----------------
create function qa.all_writes(rk uuid, pl uuid, b uuid) returns text language plpgsql as $$
declare out text := '';
begin
  out := out || coalesce(public.shared_rack_rename(rk, 'X') ->> 'outcome', 'null') || ',';
  out := out || coalesce(public.shared_rack_save_layout(rk, 'rack', 'rack_classic', 'depth', 3::smallint, 4::smallint, 1::smallint, '{"v":1}', null) ->> 'outcome', 'null') || ',';
  out := out || coalesce(public.shared_rack_set_archived(rk, true) ->> 'outcome', 'null') || ',';
  out := out || coalesce(public.shared_rack_invite(rk, test.uid(5)) ->> 'outcome', 'null') || ',';
  out := out || coalesce(public.shared_rack_set_member_role(rk, test.uid(2), 'owner') ->> 'outcome', 'null') || ',';
  out := out || coalesce(public.shared_rack_remove_member(rk, test.uid(2)) ->> 'outcome', 'null') || ',';
  out := out || coalesce(public.shared_rack_leave(rk) ->> 'outcome', 'null') || ',';
  out := out || coalesce(public.shared_rack_place(rk, b, 3::smallint, 3::smallint, 1::smallint) ->> 'outcome', 'null') || ',';
  out := out || coalesce(public.shared_rack_move(rk, pl, 1::smallint, 1::smallint, 1::smallint, 3::smallint, 4::smallint, 1::smallint) ->> 'outcome', 'null') || ',';
  out := out || coalesce(public.shared_rack_take_out(rk, pl, 1::smallint, 1::smallint, 1::smallint) ->> 'outcome', 'null');
  return out;
end $$;
grant execute on function qa.all_writes(uuid, uuid, uuid) to public;
create function qa.all_reads(rk uuid) returns text language sql as $$
  select (select count(*) from public.shared_racks(rk)) || ',' || (select count(*) from public.shared_rack_members(rk)) || ','
      || (select count(*) from public.shared_rack_bottles(rk)) || ',' || (select count(*) from public.shared_rack_events(rk)) || ','
      || (select count(*) from public.shared_rack_invitations(rk))
$$;
grant execute on function qa.all_reads(uuid) to public;

select test.as_user(4);
select set_config('qa.a_real', qa.all_writes(qa.ru('R'), qa.ru('p1'), qa.b(4)), true);
select set_config('qa.a_rand', qa.all_writes(gen_random_uuid(), gen_random_uuid(), qa.b(4)), true);
select test.rec('A1 stranger: every write answers like a random id: ' || current_setting('qa.a_real'),
  current_setting('qa.a_real') = current_setting('qa.a_rand'));
select test.rec('A1 stranger: every read is empty: ' || qa.all_reads(qa.ru('R')), qa.all_reads(qa.ru('R')) = '0,0,0,0,0');
select test.rec('A1 stranger: their own export says nothing of R (no rack, no bottle, no line)',
  position(qa.rk('R') in public.my_shared_rack_export()::text || test.my_history()::text) = 0
  and position(qa.rk('p1') in public.my_shared_rack_export()::text || test.my_history()::text) = 0
  and public.my_shared_rack_export()::text || test.my_history()::text !~ 'Garage rack');
select test.as_user(3);
select test.rec('A3 member of R2 on R: ' || qa.all_writes(qa.ru('R'), qa.ru('p1'), qa.b(3)),
  qa.all_writes(qa.ru('R'), qa.ru('p1'), qa.b(3)) = current_setting('qa.a_rand'));
select test.rec('A3 member of R2 names R''s placement on R2: move/take_out not_found',
  public.shared_rack_move(qa.ru('R2'), qa.ru('p1'), 1::smallint, 1::smallint, 1::smallint, 2::smallint, 2::smallint, 1::smallint) ->> 'outcome' = 'not_found'
  and public.shared_rack_take_out(qa.ru('R2'), qa.ru('p1'), 1::smallint, 1::smallint, 1::smallint) ->> 'outcome' = 'not_found');
select test.as_user(7);
select test.rec('A6 user without household: reads empty', qa.all_reads(qa.ru('R')) = '0,0,0,0,0');
select test.as_anon();
select qa.refused('A6 anon cannot execute shared_racks()', 'select * from public.shared_racks()');
select test.as_service();
select qa.refused('A6 service_role cannot execute shared_rack_bottles()', format('select * from public.shared_rack_bottles(%L)', qa.ru('R')));

-- ---- C. direct table access, forged bottles, ownership ------------------------------------------------------------
select test.as_user(2);
select qa.refused('C direct select on private.shared_rack_placements', 'select * from private.shared_rack_placements');
select qa.refused('C direct insert into private.shared_rack_events', format('insert into private.shared_rack_events (rack_id, event_type) values (%L, %L)', qa.ru('R'), 'bottle_placed'));
select qa.refused('C direct call of private.shared_rack_log', format('select private.shared_rack_log(%L, %L, null)', qa.ru('R'), 'bottle_placed'));
select test.rec('C1 member 2 places household 1''s bottle: bottle_not_found',
  public.shared_rack_place(qa.ru('R'), qa.u(1), 2::smallint, 1::smallint, 1::smallint) ->> 'outcome' = 'bottle_not_found');
select test.rec('C1 ... and a random bottle id answers the same',
  public.shared_rack_place(qa.ru('R'), gen_random_uuid(), 2::smallint, 1::smallint, 1::smallint) ->> 'outcome' = 'bottle_not_found');
select test.rec('C4 member 2 MOVES member 1''s bottle (by design: any member moves any bottle)',
  public.shared_rack_move(qa.ru('R'), qa.ru('p1'), 1::smallint, 1::smallint, 1::smallint, 2::smallint, 1::smallint, 1::smallint) ->> 'outcome' = 'moved');
select test.as_user(6);
select test.rec('A5 household mate of 1 (not in rack): sees no rack bottle', qa.all_reads(qa.ru('R')) = '0,0,0,0,0');
select test.rec('A5 household mate: my_shared_rack_bottles shows the household bottle without access',
  (select count(*) from public.my_shared_rack_bottles() where not has_access and rack_id is null) = 1);
select test.rec('A5 household mate cannot place household 1''s bottle into R: not_found',
  public.shared_rack_place(qa.ru('R'), qa.u(1), 3::smallint, 1::smallint, 1::smallint) ->> 'outcome' = 'not_found');

-- ---- D. the projection, as member 2, of member 1's bottle ------------------------------------------------------------
select test.as_user(2);
select test.rec('D1 foreign bottle: no bottle id, no household-scoped data',
  (select bottle_id is null and owner_user_id = test.uid(1) from public.shared_rack_bottles(qa.ru('R')) where placement_id = qa.ru('p1')));
select test.rec('D1 own bottle: bottle id given',
  (select bottle_id = qa.b(2) from public.shared_rack_bottles(qa.ru('R')) where placement_id = qa.ru('p2')));
select test.rec('D1 events of a foreign bottle carry no bottle id',
  not exists (select 1 from public.shared_rack_events(qa.ru('R')) where owner_id = test.uid(1) and bottle_id is not null));
-- every bottle here has a label photo (front_image_id, a household-scoped file): none of it reaches another household
select test.rec('D2 label photos are not shared: no image id or storage path in the projection, the history or my rack bottles',
  (select coalesce(jsonb_agg(to_jsonb(x)), '[]')::text from public.shared_rack_bottles(qa.ru('R')) x) !~ '(labels/|\.jpg|image|photo)'
  and position(qa.img(1)::text in (select coalesce(jsonb_agg(to_jsonb(x)), '[]')::text from public.shared_rack_bottles(qa.ru('R')) x)) = 0
  and position(qa.img(2)::text in (select coalesce(jsonb_agg(to_jsonb(x)), '[]')::text from public.shared_rack_bottles(qa.ru('R')) x)) = 0
  and (select coalesce(jsonb_agg(to_jsonb(x)), '[]')::text from public.shared_rack_events(qa.ru('R'), null, 100) x) !~ '(labels/|\.jpg|image|photo)'
  and position(qa.img(1)::text in (select coalesce(jsonb_agg(to_jsonb(x)), '[]')::text from public.shared_rack_events(qa.ru('R'), null, 100) x)) = 0
  and (select coalesce(jsonb_agg(to_jsonb(x)), '[]')::text from public.my_shared_rack_bottles() x) !~ '(labels/|\.jpg|image|photo)');
select qa.zero('D2 ...and the member still cannot read the other household''s image row', format($q$select count(*) from public.bottle_images where id = %L$q$, qa.img(1)));
-- who may take a bottle out (owner decision 2026-12-06): the bottle's owner or an owner of the rack, never a plain member
select test.rec('D3 a plain member cannot take out the rack owner''s bottle: forbidden, distinct from a stranger''s not_found, nothing written',
  public.shared_rack_take_out(qa.ru('R'), qa.ru('p1'), 2::smallint, 1::smallint, 1::smallint) ->> 'outcome' = 'forbidden');
select test.su();
select test.rec('D3 ...the rack owner''s bottle still stands there, and no taking-out was written',
  (select count(*) from private.shared_rack_placements where id = qa.ru('p1')) = 1
  and not exists (select 1 from private.shared_rack_events where event_type = 'bottle_taken_out'));
-- ---- E. revoked member ---------------------------------------------------------------------------------------------
select test.as_user(1);
select test.rec('setup: owner removes member 2', public.shared_rack_remove_member(qa.ru('R'), test.uid(2)) ->> 'outcome' = 'removed');
select test.as_user(2);
select test.rec('E revoked member: every write answers like a random id: ' || qa.all_writes(qa.ru('R'), qa.ru('p2'), qa.u(2)),
  qa.all_writes(qa.ru('R'), qa.ru('p2'), qa.u(2)) = current_setting('qa.a_rand'));
select test.rec('E revoked member: reads empty', qa.all_reads(qa.ru('R')) = '0,0,0,0,0');
select test.rec('E revoked member: old accepted invitation does not let them back in',
  coalesce(public.shared_rack_respond_invitation(qa.ru('inv'), true) ->> 'outcome', '') <> 'accepted');
select test.rec('E revoked member: own bottle still listed, rack hidden',
  (select count(*) from public.my_shared_rack_bottles() where bottle_id = qa.b(2) and not has_access and rack_id is null) = 1);
select test.rec('E revoked member can withdraw own bottle', public.shared_rack_withdraw_bottle(qa.b(2)) ->> 'outcome' = 'withdrawn');
select test.as_user(4);
select test.rec('E stranger cannot withdraw someone else''s bottle', public.shared_rack_withdraw_bottle(qa.b(1)) ->> 'outcome' = 'not_found');

-- Member 2 is asked back, puts a bottle in and moves member 1's: a living, ACTIVE member named in the history again
-- (their earlier lines no longer name them: a removal clears them from the rack's history, owner decision 2026-12-06)
select test.su();
select test.rec('E removal: no line of R names member 2 any more, and none is gone',
  (select count(*) from private.shared_rack_events where rack_id = qa.ru('R') and test.uid(2) in (actor_id, owner_id, subject_id)) = 0
  and (select count(*) from private.shared_rack_events where rack_id = qa.ru('R') and event_type in ('member_joined', 'bottle_placed', 'bottle_moved', 'member_removed', 'bottle_withdrawn')) = 6);
do $$
declare j jsonb;
begin
  perform test.as_user(1);
  j := public.shared_rack_invite(qa.ru('R'), test.uid(2));
  perform test.as_user(2);
  perform test.rec('setup: member 2 back in R, a bottle placed, member 1''s moved',
    public.shared_rack_respond_invitation((j ->> 'invitation_id')::uuid, true) ->> 'outcome' = 'accepted'
    and public.shared_rack_place(qa.ru('R'), qa.u(2), 3::smallint, 3::smallint, 1::smallint) ->> 'outcome' = 'placed'
    and public.shared_rack_move(qa.ru('R'), qa.ru('p1'), 2::smallint, 1::smallint, 1::smallint, 3::smallint, 4::smallint, 1::smallint) ->> 'outcome' = 'moved');
end $$;

-- ---- G. history append-only, as the table owner (superuser here) ---------------------------------------------------
select test.su();
select qa.refused('G1 superuser UPDATE of an event refused', 'update private.shared_rack_events set actor_name = ''forged''');
select qa.refused('G1 superuser DELETE of events refused', 'delete from private.shared_rack_events');
select qa.refused('G1 superuser TRUNCATE refused', 'truncate private.shared_rack_events');
select qa.refused('G1 superuser: setting actor_id NULL for a LIVING account refused', format('update private.shared_rack_events set actor_id = null where actor_id = %L', test.uid(1)));
select qa.refused('G4 deleting a rack is impossible while it has history', format('delete from private.shared_racks where id = %L', qa.ru('R')));
-- The one exception (owner decision 2026-12-06): an account's deletion clears its references AND the names next to
-- them. It cannot be used for anything else.
select qa.refused('G5 a LIVING account''s name cannot be cleared', format('update private.shared_rack_events set actor_name = null where actor_id = %L', test.uid(1)));
select qa.refused('G5 ...not together with its reference either', format('update private.shared_rack_events set actor_id = null, actor_name = null where actor_id = %L', test.uid(1)));
select qa.refused('G5 ...not as owner or subject', format('update private.shared_rack_events set owner_name = null where owner_id = %L', test.uid(1)));
select qa.refused('G5 ...not a subject either (an active member of the rack)', format('update private.shared_rack_events set subject_id = null, subject_name = null where subject_id = %L', test.uid(2)));
select qa.refused('G5 an update that changes nothing is no exception', 'update private.shared_rack_events set actor_name = actor_name');
select test.rec('G5 the trigger cannot be called directly', test.error_of('select private.shared_rack_events_append_only()') like '%can only be called as triggers');
select test.as_user(1);
select qa.refused('G5 ...and a signed-in person may not even try', 'select private.shared_rack_events_append_only()');
select test.su();
select qa.refused('G5 a line naming someone without an account cannot be written, even by the table owner',
  format($q$insert into private.shared_rack_events (rack_id, event_type, owner_name) values (%L, 'bottle_placed', 'Somebody')$q$, qa.ru('R')));
-- A reference to an account that is gone WITHOUT the foreign key having run (the database owner switches every
-- trigger off with session_replication_role, deletes user 2, and switches them on again): the exception is narrow
-- even then.
select test.rec('G6 setup: user 2 is named in the history',
  (select count(*) from private.shared_rack_events where actor_id = test.uid(2) and actor_name is not null) >= 3
  and (select count(*) from private.shared_rack_events where actor_id = test.uid(2) and owner_id = test.uid(1)) = 1);
set local session_replication_role = replica;
delete from auth.users where id = test.uid(2);
set local session_replication_role = origin;
select qa.refused('G6 gone account: clearing its reference AND changing anything else is refused',
  format($q$update private.shared_rack_events set actor_id = null, wine = '{}' where actor_id = %L$q$, test.uid(2)));
select qa.refused('G6 ...replacing its name with another is refused',
  format($q$update private.shared_rack_events set actor_id = null, actor_name = 'someone else' where actor_id = %L$q$, test.uid(2)));
select qa.refused('G6 ...clearing its name but keeping the reference is refused',
  format($q$update private.shared_rack_events set actor_name = null where actor_id = %L$q$, test.uid(2)));
select qa.refused('G6 ...clearing a LIVING account in the same update is refused',
  format($q$update private.shared_rack_events set actor_id = null, owner_id = null where actor_id = %L and owner_id = %L$q$, test.uid(2), test.uid(1)));
select qa.refused('G6 ...pointing it at someone else is refused',
  format($q$update private.shared_rack_events set actor_id = %L where actor_id = %L$q$, test.uid(4), test.uid(2)));
-- (one statement for all three references: every row here was written in this same transaction, so Postgres
-- re-checks the foreign keys a row still has, and one that still names the gone account would be refused for that)
select test.rec('G6 clearing ONLY the gone account''s references goes through',
  test.error_of(format($q$update private.shared_rack_events
       set actor_id = case when actor_id = %1$L then null else actor_id end,
           owner_id = case when owner_id = %1$L then null else owner_id end,
           subject_id = case when subject_id = %1$L then null else subject_id end
     where %1$L in (actor_id, owner_id, subject_id)$q$, test.uid(2))) = '');
select test.rec('G6 ...and took the names along although it did not ask: no line names user 2, none has a name without its account',
  not exists (select 1 from private.shared_rack_events where test.uid(2) in (actor_id, owner_id, subject_id))
  and not exists (select 1 from private.shared_rack_events where 'Person 2' in (actor_name, owner_name, subject_name))
  and not exists (select 1 from private.shared_rack_events
                   where (actor_id is null and actor_name is not null) or (owner_id is null and owner_name is not null)
                      or (subject_id is null and subject_name is not null))
  and exists (select 1 from private.shared_rack_events where 'Person 1' in (actor_name, owner_name, subject_name)));
select qa.refused('G6 ...and once cleared, a line is closed again: nothing more changes',
  format($q$update private.shared_rack_events set actor_name = null where rack_id = %L$q$, qa.ru('R')));

-- Every column outside what an exception may change, changed together with a change the exception allows (`allowed`)
-- on the lines `lines` selects: each such update must be refused BY THE APPEND-ONLY TRIGGER (not by something else).
create function qa.columns_closed(allowed text, lines text) returns boolean language plpgsql as $$
declare c text; e text; ok boolean := true;
begin
  foreach c in array array[
    'id = gen_random_uuid()', 'rack_id = ' || quote_literal(qa.ru('R2')), 'event_type = ''member_role_changed''',
    'placement_id = gen_random_uuid()', 'wine = ''{"name": "Forged"}''',
    'from_row = 1, from_col = 1, from_index = 1', 'to_row = to_row + 1', 'to_col = to_col + 1', 'to_index = to_index + 1'] loop
    e := test.error_of(format('update private.shared_rack_events set %s, %s where %s', allowed, c, lines));
    if e not like '%shared_rack_events_append_only%' then
      ok := false; raise notice 'INFO column change "%" was not refused by the trigger: %', c, coalesce(nullif(e, ''), 'it went through');
    end if;
  end loop;
  return ok;
end $$;
grant execute on function qa.columns_closed(text, text) to public;

-- ---- G7. the departure exception (owner decision 2026-12-06): a line forgets someone no longer in ITS rack ------------
-- Member 5 joins R and R2 and acts in both. The database owner then ends their membership of R BY HAND, without the
-- clearing a departure does, so the lines still name them: what may and may not be done to those lines.
do $$
declare j jsonb;
begin
  perform test.as_user(1);
  j := public.shared_rack_invite(qa.ru('R'), test.uid(5));
  perform test.as_user(5);
  perform test.rec('G7 setup: member 5 joins R', public.shared_rack_respond_invitation((j ->> 'invitation_id')::uuid, true) ->> 'outcome' = 'accepted');
  perform test.as_user(3);
  j := public.shared_rack_invite(qa.ru('R2'), test.uid(5));
  perform test.as_user(5);
  perform test.rec('G7 setup: ...and R2, places a bottle in R and moves member 1''s',
    public.shared_rack_respond_invitation((j ->> 'invitation_id')::uuid, true) ->> 'outcome' = 'accepted'
    and public.shared_rack_place(qa.ru('R'), qa.u(5), 1::smallint, 3::smallint, 1::smallint) ->> 'outcome' = 'placed'
    and public.shared_rack_move(qa.ru('R'), qa.ru('p1'), 3::smallint, 4::smallint, 1::smallint, 1::smallint, 4::smallint, 1::smallint) ->> 'outcome' = 'moved');
end $$;
select test.su();
update private.shared_rack_members set status = 'left', ended_at = now() where rack_id = qa.ru('R') and user_id = test.uid(5);
select test.rec('G7 setup: three lines of R and one of R2 name member 5, who is now in R2 only',
  (select count(*) from private.shared_rack_events where rack_id = qa.ru('R') and actor_id = test.uid(5)) = 3
  and (select count(*) from private.shared_rack_events where rack_id = qa.ru('R2') and actor_id = test.uid(5)) = 1);
select qa.refused('G7 a line of a rack they are STILL in cannot forget them',
  format($q$update private.shared_rack_events set actor_id = null, actor_name = null, subject_id = null, subject_name = null where rack_id = %L and actor_id = %L$q$, qa.ru('R2'), test.uid(5)));
select qa.refused('G7 ...nor the lines of both racks in one update',
  format($q$update private.shared_rack_events set actor_id = null where actor_id = %L$q$, test.uid(5)));
select test.rec('G7 forgetting them AND changing any other column is refused: id, rack, type, placement, wine, either spot',
  qa.columns_closed('actor_id = null', format($q$rack_id = %L and actor_id = %L and event_type = 'bottle_placed'$q$, qa.ru('R'), test.uid(5))));
select qa.refused('G7 forgetting them AND changing anything else is refused',
  format($q$update private.shared_rack_events set actor_id = null, to_row = 2 where rack_id = %L and actor_id = %L and to_row is not null$q$, qa.ru('R'), test.uid(5)));
select qa.refused('G7 ...dropping the bottle with it is refused (that is for a line past 36 months only)',
  format($q$update private.shared_rack_events set actor_id = null, bottle_id = null where rack_id = %L and actor_id = %L and bottle_id is not null$q$, qa.ru('R'), test.uid(5)));
select qa.refused('G7 ...so is moving its time to the start of its day',
  format($q$update private.shared_rack_events set actor_id = null, occurred_at = date_trunc('day', occurred_at, 'UTC') where rack_id = %L and actor_id = %L$q$, qa.ru('R'), test.uid(5)));
select qa.refused('G7 ...replacing their name with another',
  format($q$update private.shared_rack_events set actor_name = 'Someone else' where rack_id = %L and actor_id = %L$q$, qa.ru('R'), test.uid(5)));
select qa.refused('G7 ...clearing the name but keeping the reference',
  format($q$update private.shared_rack_events set actor_name = null where rack_id = %L and actor_id = %L$q$, qa.ru('R'), test.uid(5)));
select qa.refused('G7 ...pointing the line at someone else',
  format($q$update private.shared_rack_events set actor_id = %L where rack_id = %L and actor_id = %L$q$, test.uid(4), qa.ru('R'), test.uid(5)));
select qa.refused('G7 ...forgetting someone who is still in R in the same update (member 1, whose bottle they moved)',
  format($q$update private.shared_rack_events set actor_id = null, owner_id = null where rack_id = %L and actor_id = %L and owner_id = %L$q$, qa.ru('R'), test.uid(5), test.uid(1)));
select test.rec('G7 forgetting ONLY the person who left, in ONLY that rack, goes through',
  test.error_of(format($q$update private.shared_rack_events
       set actor_id = case when actor_id = %1$L then null else actor_id end,
           owner_id = case when owner_id = %1$L then null else owner_id end,
           subject_id = case when subject_id = %1$L then null else subject_id end
     where rack_id = %2$L and %1$L in (actor_id, owner_id, subject_id)$q$, test.uid(5), qa.ru('R'))) = '');
-- (a statement of its own: one SELECT reads the snapshot it started with)
select test.rec('G7 ...no line of R names them any more, R2 still does, and member 1 is still named where they moved the bottle',
  not exists (select 1 from private.shared_rack_events where rack_id = qa.ru('R') and test.uid(5) in (actor_id, owner_id, subject_id))
  and not exists (select 1 from private.shared_rack_events where rack_id = qa.ru('R') and 'Person 5' in (actor_name, owner_name, subject_name))
  and exists (select 1 from private.shared_rack_events where rack_id = qa.ru('R2') and actor_id = test.uid(5) and actor_name = 'Person 5')
  and exists (select 1 from private.shared_rack_events where rack_id = qa.ru('R') and event_type = 'bottle_moved' and actor_id is null and owner_id = test.uid(1) and owner_name = 'Person 1'));
select qa.refused('G7 ...and a reference once cleared is never set again',
  format($q$update private.shared_rack_events set actor_id = %L where rack_id = %L and event_type = 'member_joined' and actor_id is null$q$, test.uid(5), qa.ru('R')));
select test.rec('G7 the placement of their bottle still names them: it still stands there',
  exists (select 1 from private.shared_rack_placements where rack_id = qa.ru('R') and bottle_id = qa.u(5) and owner_user_id = test.uid(5) and owner_name = 'Person 5'));

-- ---- G8. the ageing exception: only on a line older than 36 months, and only the four things the retention does -------
set local session_replication_role = replica;      -- (the database owner makes some lines of R old, by hand)
update private.shared_rack_events set occurred_at = occurred_at - interval '37 months'
 where rack_id = qa.ru('R') and event_type in ('rack_created', 'bottle_placed');
set local session_replication_role = origin;
select test.rec('G8 setup: old lines in R that still name member 1 and carry a bottle id and a rack name',
  exists (select 1 from private.shared_rack_events where rack_id = qa.ru('R') and occurred_at < now() - interval '36 months' and actor_id = test.uid(1) and bottle_id is not null)
  and exists (select 1 from private.shared_rack_events where rack_id = qa.ru('R') and event_type = 'rack_created' and detail ? 'name' and occurred_at < now() - interval '36 months'));
select test.rec('G8 an old line: dropping its bottle AND changing any other column is refused: id, rack, type, placement, wine, either spot',
  qa.columns_closed('bottle_id = null', format($q$rack_id = %L and event_type = 'bottle_placed' and occurred_at < now() - interval '36 months'$q$, qa.ru('R'))));
select qa.refused('G8 an old line: the wine cannot change',
  format($q$update private.shared_rack_events set wine = '{}' where rack_id = %L and event_type = 'bottle_placed' and occurred_at < now() - interval '36 months'$q$, qa.ru('R')));
select qa.refused('G8 ...nor its spot, its placement or its type',
  format($q$update private.shared_rack_events set to_col = to_col + 1, placement_id = gen_random_uuid() where rack_id = %L and event_type = 'bottle_placed' and occurred_at < now() - interval '36 months'$q$, qa.ru('R')));
select qa.refused('G8 ...its time only to the start of its day: not a day earlier',
  format($q$update private.shared_rack_events set occurred_at = date_trunc('day', occurred_at, 'UTC') - interval '1 day' where rack_id = %L and occurred_at < now() - interval '36 months'$q$, qa.ru('R')));
select qa.refused('G8 ...and not later',
  format($q$update private.shared_rack_events set occurred_at = occurred_at + interval '1 hour' where rack_id = %L and occurred_at < now() - interval '36 months'$q$, qa.ru('R')));
select qa.refused('G8 ...its bottle id only to nothing, never to another',
  format($q$update private.shared_rack_events set bottle_id = gen_random_uuid() where rack_id = %L and bottle_id is not null and occurred_at < now() - interval '36 months'$q$, qa.ru('R')));
select qa.refused('G8 ...the detail of a bottle line not at all',
  format($q$update private.shared_rack_events set detail = '{"x": 1}' where rack_id = %L and event_type = 'bottle_placed' and occurred_at < now() - interval '36 months'$q$, qa.ru('R')));
select qa.refused('G8 ...and of a rack_created line only by dropping the name, not by writing another',
  format($q$update private.shared_rack_events set detail = '{"name": "Forged"}' where rack_id = %L and event_type = 'rack_created'$q$, qa.ru('R')));
select qa.refused('G8 a line YOUNGER than 36 months: no bottle id dropped',
  format($q$update private.shared_rack_events set bottle_id = null where rack_id = %L and bottle_id is not null and occurred_at > now() - interval '36 months'$q$, qa.ru('R')));
select qa.refused('G8 ...no time moved to the start of its day',
  format($q$update private.shared_rack_events set occurred_at = date_trunc('day', occurred_at, 'UTC') where rack_id = %L and occurred_at > now() - interval '36 months' and occurred_at <> date_trunc('day', occurred_at, 'UTC')$q$, qa.ru('R')));
select qa.refused('G8 ...no active member forgotten',
  format($q$update private.shared_rack_events set owner_id = null where rack_id = %L and owner_id = %L and occurred_at > now() - interval '36 months'$q$, qa.ru('R'), test.uid(1)));
select test.rec('G8 exactly what the retention does to an old line goes through: nobody, no bottle, the day, no rack name',
  test.error_of(format($q$update private.shared_rack_events
       set actor_id = null, owner_id = null, subject_id = null, bottle_id = null,
           occurred_at = date_trunc('day', occurred_at, 'UTC'),
           detail = case when event_type in ('rack_created', 'rack_renamed') then nullif(detail - array['name', 'from', 'to'], '{}'::jsonb) else detail end
     where rack_id = %L and occurred_at < now() - interval '36 months'$q$, qa.ru('R'))) = '');
select test.rec('G8 ...and that is all that changed: what happened, the wine, the spot and the placement are there',
  not exists (select 1 from private.shared_rack_events where rack_id = qa.ru('R') and occurred_at < now() - interval '36 months'
                    and (actor_id is not null or actor_name is not null or owner_id is not null or owner_name is not null or bottle_id is not null
                         or occurred_at <> date_trunc('day', occurred_at, 'UTC') or detail ? 'name'))
  and (select count(*) from private.shared_rack_events where rack_id = qa.ru('R') and event_type = 'bottle_placed' and placement_id is not null and to_row is not null and wine is not null and occurred_at < now() - interval '36 months') >= 3);

-- ---- G9. purging a rack: only a rack archived, empty, and SETTLED (emptied) more than 24 months ago; TRUNCATE never ------
do $$
declare j jsonb; r3 uuid;
begin
  perform test.as_user(4);
  r3 := (public.shared_rack_create('Old rack', 'rack', 'rack_classic', 'depth', 2::smallint, 2::smallint, 1::smallint, null) ->> 'rack_id')::uuid;
  perform test.rec('G9 setup: a rack of member 4 with a bottle in it, archived',
    public.shared_rack_place(r3, qa.u(4), 1::smallint, 1::smallint, 1::smallint) ->> 'outcome' = 'placed'
    and public.shared_rack_set_archived(r3, true) ->> 'outcome' = 'archived');
  perform test.su(); insert into qa.r values ('R3', r3::text);
end $$;
set local session_replication_role = replica;      -- (all of it made 25 months old, by hand)
update private.shared_racks set archived_at = archived_at - interval '25 months' where id = qa.ru('R3');
update private.shared_rack_events set occurred_at = occurred_at - interval '25 months' where rack_id = qa.ru('R3');
set local session_replication_role = origin;
select qa.refused('G9 a rack archived long ago, quiet, but with a bottle still in it: its history cannot be deleted',
  format('delete from private.shared_rack_events where rack_id = %L', qa.ru('R3')));
select test.rec('G9 ...and the retention leaves it alone',
  (private.shared_rack_retention() ->> 'racks')::int = 0);
select test.rec('G9 ...whole: an archived rack with a bottle in it is never purged, the bottle never released',
  exists (select 1 from private.shared_racks where id = qa.ru('R3'))
  and exists (select 1 from private.shared_rack_placements where rack_id = qa.ru('R3') and bottle_id = qa.u(4)));
do $$
begin
  perform test.as_user(4);
  perform test.rec('G9 setup: its owner takes the bottle out (an archived rack lets bottles out)',
    public.shared_rack_take_out(qa.ru('R3'), (select placement_id from public.shared_rack_bottles(qa.ru('R3'))), 1::smallint, 1::smallint, 1::smallint) ->> 'outcome' = 'taken_out');
  perform test.su();
end $$;
select test.rec('G9 ...taking the last bottle out settled it, now (the clock starts here, not at archiving)',
  exists (select 1 from private.shared_racks where id = qa.ru('R3') and settled_at > now() - interval '1 hour'
                                               and archived_at < now() - interval '24 months'));
select qa.refused('G9 archived 25 months ago, empty, but settled just now: refused',
  format('delete from private.shared_rack_events where rack_id = %L', qa.ru('R3')));
update private.shared_racks set settled_at = now() - interval '1 month' where id = qa.ru('R3');
select qa.refused('G9 settled only a month ago: refused',
  format('delete from private.shared_rack_events where rack_id = %L', qa.ru('R3')));
select qa.refused('G9 a settled time cannot be given to a rack that is not archived (R)',
  format('update private.shared_racks set settled_at = now() - interval ''25 months'' where id = %L', qa.ru('R')));
update private.shared_racks set settled_at = now() - interval '25 months' where id = qa.ru('R3');
select qa.refused('G9 a rack that is not archived: refused (R)', format('delete from private.shared_rack_events where rack_id = %L', qa.ru('R')));
select qa.refused('G9 one statement over a purgeable rack AND another: refused as a whole',
  format('delete from private.shared_rack_events where rack_id in (%L, %L)', qa.ru('R3'), qa.ru('R')));
select qa.refused('G9 TRUNCATE is refused, also when every rack could go', 'truncate private.shared_rack_events');
select test.rec('G9 archived, empty, settled 25 months ago: the retention deletes it',
  (private.shared_rack_retention() ->> 'racks')::int = 1);
select test.rec('G9 ...whole, and only it; the bottle that stood in it is still its household''s',
  not exists (select 1 from private.shared_racks where id = qa.ru('R3'))
  and not exists (select 1 from private.shared_rack_events where rack_id = qa.ru('R3'))
  and not exists (select 1 from private.shared_rack_members where rack_id = qa.ru('R3'))
  and exists (select 1 from private.shared_racks where id = qa.ru('R'))
  and exists (select 1 from public.bottles where id = qa.u(4) and status = 'in_cellar'));

-- ---- H. deletions: the account of user 3 (sole owner of R2 and of household 3) ---------------------------------
select qa.snap('events_before', 'select count(*) as n from private.shared_rack_events');
delete from auth.users where id = test.uid(3);
select test.rec('H account deletion: no event deleted',
  (select count(*) from private.shared_rack_events) >= (select (v::jsonb -> 0 ->> 'n')::int from qa.snaps where tag = 'events_before'));
select test.rec('H account + household gone: its placement in R2 ended with a bottle_removed event, owner nulled',
  not exists (select 1 from private.shared_rack_placements where rack_id = qa.ru('R2'))
  and exists (select 1 from private.shared_rack_events where rack_id = qa.ru('R2') and event_type = 'bottle_removed'
                and owner_id is null));
select test.rec('H ...and no line anywhere still carries a name without its account',
  not exists (select 1 from private.shared_rack_events where actor_id = test.uid(3) or owner_id = test.uid(3) or subject_id = test.uid(3))
  and not exists (select 1 from private.shared_rack_events
                   where (actor_id is null and actor_name is not null) or (owner_id is null and owner_name is not null)
                      or (subject_id is null and subject_name is not null))
  and not exists (select 1 from private.shared_rack_placements where owner_user_id is null and owner_name is not null));

-- ---- replay: occupancy rebuilt from the history equals the placements table ----------------------------------------
select test.rec('replay: the history rebuilds the occupancy exactly',
  (select coalesce(jsonb_agg(x order by x), '[]') from (
     select distinct on (e.placement_id) jsonb_build_array(e.placement_id, e.to_row, e.to_col, e.to_index) x, e.event_type
       from private.shared_rack_events e where e.placement_id is not null
      order by e.placement_id, e.seq desc) z where z.event_type in ('bottle_placed', 'bottle_moved'))
  = (select coalesce(jsonb_agg(jsonb_build_array(p.id, p.loc_row, p.loc_col, p.loc_index) order by jsonb_build_array(p.id, p.loc_row, p.loc_col, p.loc_index)), '[]')
       from private.shared_rack_placements p));

rollback;
