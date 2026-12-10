-- Shared racks (0066), privacy (owner decisions and amendment of 2026-12-06, ADR-010 §15): an archived rack and when it
-- SETTLES, the reminder for bottles left in an archived rack, the privacy requests register and each right on its own,
-- the self-proving exceptions behind them, the retention of requests and of its own run log, the operator's counts,
-- and that a person's own cellar is never touched by any of it.
-- People: 1 Ann (owner of every rack), 2 Bob and 3 Cy (members, each with a household of their own), 4 Dee (in no
-- rack).
begin;

create function test.pv_count(q text) returns bigint language plpgsql security definer as $$
declare n bigint;
begin
  execute 'select count(*) from (' || q || ') s' into n;
  return n;
end $$;
create function test.pv_val(q text) returns text language plpgsql security definer as $$
declare t text;
begin
  execute q into t;
  return t;
end $$;
create function test.pv_place(rack uuid, bottle uuid, r int, c int) returns text language sql as
  $$ select public.shared_rack_place(rack, bottle, r::smallint, c::smallint, 1::smallint) ->> 'outcome' $$;
create function test.pv_move(rack uuid, placement uuid, fr int, fc int, tr int, tc int) returns text language sql as
  $$ select public.shared_rack_move(rack, placement, fr::smallint, fc::smallint, 1::smallint, tr::smallint, tc::smallint, 1::smallint) ->> 'outcome' $$;
create function test.pv_take_out(rack uuid, placement uuid, fr int, fc int) returns text language sql as
  $$ select public.shared_rack_take_out(rack, placement, fr::smallint, fc::smallint, 1::smallint) ->> 'outcome' $$;
create function test.pv_rack(name text) returns uuid language sql as
  $$ select (public.shared_rack_create(name, 'rack', 'rack_classic', 'depth', 4::smallint, 6::smallint, 1::smallint, null) ->> 'rack_id')::uuid $$;
create function test.pv_join(rack uuid, who int) returns text language plpgsql as $$
declare inv uuid;
begin
  perform test.as_user(1);
  inv := (public.shared_rack_invite(rack, test.uid(who)) ->> 'invitation_id')::uuid;
  perform test.as_user(who);
  return public.shared_rack_respond_invitation(inv, true) ->> 'outcome';
end $$;
-- A PERSON'S OWN CELLAR, everything of it these functions must never change: their bottles (with price, shop and
-- notes), what is added to them, their photos, their tastings, their favourites and their wishlist.
create function test.pv_private_hash() returns text language sql stable security definer as $$
  select md5(concat_ws('|',
    (select coalesce(jsonb_agg(to_jsonb(x) order by x.id)::text, '') from public.bottles x),
    (select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text, '') from public.bottle_extras x),
    (select coalesce(jsonb_agg(to_jsonb(x) order by x.id)::text, '') from public.bottle_images x),
    (select coalesce(jsonb_agg(to_jsonb(x) order by x.id)::text, '') from public.tastings x),
    (select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text, '') from public.favorites x),
    (select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text)::text, '') from public.wishlist_items x)))
$$;
-- The placement of a bottle, read as the superuser.
create function test.pv_pl(bottle uuid) returns uuid language sql stable security definer as
  $$ select id from private.shared_rack_placements where bottle_id = bottle $$;
grant execute on all functions in schema test to public;

do $$
declare
  h1 uuid; h2 uuid; h3 uuid; cp uuid; cw uuid; v uuid;
  a1 uuid; a2 uuid; a3 uuid; b1 uuid; b2 uuid; b3 uuid; b4 uuid; c1 uuid;
  r uuid; s uuid; t uuid; u uuid;
  q1 uuid; q2 uuid; q3 uuid; q4 uuid; q5 uuid; q6 uuid; q7 uuid; q8 uuid; q9 uuid;
  j jsonb; hb text; n bigint; m bigint; f text; ok boolean;
begin
  perform test.mk_users(4);
  perform test.as_user(1); h1 := public.create_household('Ann home');
  update public.profiles set display_name = 'Ann' where id = auth.uid();
  perform test.as_user(2); h2 := public.create_household('Bob home');
  update public.profiles set display_name = 'Bob' where id = auth.uid();
  perform test.as_user(3); h3 := public.create_household('Cy home');
  update public.profiles set display_name = 'Cy' where id = auth.uid();
  perform test.as_user(4); perform public.create_household('Dee home');
  update public.profiles set display_name = 'Dee' where id = auth.uid();

  perform test.as_service();
  insert into public.producers (name, status, origin) values ('Privacy Estate', 'canonical', 'verified') returning id into cp;
  insert into public.wines (producer_id, name, wine_type, status, origin)
    values (cp, 'Quiet Red', 'red', 'canonical', 'verified') returning id into cw;
  insert into public.wine_vintages (wine_id, year) values (cw, 2018) returning id into v;

  perform test.as_user(1);
  insert into public.bottles (household_id, vintage_id) values (h1, v) returning id into a1;
  insert into public.bottles (household_id, vintage_id) values (h1, v) returning id into a2;
  insert into public.bottles (household_id, vintage_id) values (h1, v) returning id into a3;
  perform test.as_user(2);
  insert into public.bottles (household_id, vintage_id, purchase_price_cents, currency, purchased_from, notes)
    values (h2, v, 4321, 'EUR', 'PRIVATESHOP', 'PRIVATENOTE') returning id into b1;
  insert into public.bottles (household_id, vintage_id) values (h2, v) returning id into b2;
  insert into public.bottles (household_id, vintage_id) values (h2, v) returning id into b3;
  insert into public.bottles (household_id, vintage_id) values (h2, v) returning id into b4;
  insert into public.tastings (household_id, vintage_id, bottle_id, score, note) values (h2, v, b3, 4, 'PRIVATETASTING');
  insert into public.bottle_images (household_id, side, original_path) values (h2, 'front', h2::text || '/p/original.jpg');
  perform test.as_user(3);
  insert into public.bottles (household_id, vintage_id) values (h3, v) returning id into c1;

  -- two racks of Ann's: the Office (Bob and Cy) and the Hall (Bob)
  perform test.as_user(1);
  r := test.pv_rack('Office');
  s := test.pv_rack('Hall');
  perform test.rec('setup: Bob and Cy join the Office, Bob the Hall',
    test.pv_join(r, 2) = 'accepted' and test.pv_join(r, 3) = 'accepted' and test.pv_join(s, 2) = 'accepted');
  perform test.as_user(1); perform test.pv_place(r, a1, 1, 1);
  perform test.as_user(2); perform test.pv_place(r, b1, 1, 2); perform test.pv_place(s, b2, 1, 1);
  perform test.pv_move(r, test.pv_pl(a1), 1, 1, 2, 1);
  perform test.as_user(3); perform test.pv_place(r, c1, 1, 3);
  perform test.su();
  hb := test.pv_private_hash();
  perform test.rec('setup: the Office names Bob and Cy in its history, the Hall names Bob',
    test.pv_count(format('select 1 from private.shared_rack_events where rack_id = %L and %L in (actor_id, owner_id, subject_id)', r, test.uid(2))) >= 3
    and test.pv_count(format('select 1 from private.shared_rack_events where rack_id = %L and %L in (actor_id, owner_id, subject_id)', r, test.uid(3))) >= 2
    and test.pv_count(format('select 1 from private.shared_rack_events where rack_id = %L and %L in (actor_id, owner_id, subject_id)', s, test.uid(2))) >= 2);

  -- ================================================================================================
  -- 1. The register and the operator's functions are out of reach of every API role
  -- ================================================================================================
  ok := true;
  foreach f in array array['shared_rack_privacy_requests', 'shared_rack_retention_runs'] loop
    ok := ok and (select bool_and(not has_table_privilege(x, 'private.' || f, 'select,insert,update,delete,truncate,references,trigger'))
                    from unnest(array['anon', 'authenticated', 'service_role']) x);
  end loop;
  perform test.rec('no API role holds any privilege on the requests register or the run log', ok);
  perform test.rec('no API role can call a request function, the removal, the retention or the private reads',
    (select bool_and(not has_function_privilege(x, g, 'execute'))
       from unnest(array['anon', 'authenticated', 'service_role']) x,
            unnest(array['private.shared_rack_request_open(uuid, text, uuid, timestamptz, uuid)',
                         'private.shared_rack_request_decide(uuid, boolean, uuid)', 'private.shared_rack_request_close(uuid, uuid)',
                         'private.shared_rack_resync_names(uuid, uuid)', 'private.shared_rack_forget_person(uuid)',
                         'private.shared_rack_remove_person(uuid, uuid)', 'private.shared_rack_retention(int)',
                         'private.shared_rack_export(uuid)', 'private.shared_rack_export_head(uuid)',
                         'private.shared_rack_history_page(uuid, uuid, int)', 'private.shared_rack_bottles_of(uuid)',
                         'private.shared_rack_masked(uuid, uuid)', 'private.shared_rack_may_forget(uuid, uuid, timestamptz)',
                         'private.shared_rack_request_verify(uuid, uuid)', 'private.shared_rack_request_extend(uuid, text, int)',
                         'private.shared_rack_held(uuid)', 'private.shared_rack_depart(uuid, uuid)',
                         'private.shared_rack_masked_users(uuid)',
                         'private.shared_rack_hold_ends(text, text, timestamptz, timestamptz, timestamptz)',
                         'private.shared_rack_unlink(uuid, uuid)', 'private.shared_rack_sweep_person(uuid)',
                         'private.shared_rack_lock_racks_of(uuid)', 'private.shared_rack_admin_person(text)',
                         'private.shared_rack_admin_ok(uuid)']) g));
  perform test.rec('the admin portal''s request functions are for the service role only',
    (select bool_and(has_function_privilege('service_role', g, 'execute')
                     and not has_function_privilege('authenticated', g, 'execute')
                     and not has_function_privilege('anon', g, 'execute'))
       from unnest(array['public.admin_shared_rack_requests(uuid, text)',
                         'public.admin_shared_rack_request_open(uuid, text, text, timestamptz)',
                         'public.admin_shared_rack_request_verify(uuid, uuid)',
                         'public.admin_shared_rack_request_extend(uuid, uuid, text, int)',
                         'public.admin_shared_rack_request_decide(uuid, uuid, boolean)',
                         'public.admin_shared_rack_request_close(uuid, uuid)',
                         'public.admin_shared_rack_remove_person(uuid, text)']) g));
  perform test.rec('the operator''s counts are for the service role only',
    has_function_privilege('service_role', 'public.admin_shared_racks_privacy()', 'execute')
    and not has_function_privilege('authenticated', 'public.admin_shared_racks_privacy()', 'execute')
    and not has_function_privilege('anon', 'public.admin_shared_racks_privacy()', 'execute'));
  perform test.as_user(1);
  perform test.rec('a signed-in person cannot open a request, read the register or the counts',
    test.denied(format('select private.shared_rack_request_open(%L, ''erasure'')', test.uid(1)))
    and test.denied('select 1 from private.shared_rack_privacy_requests')
    and test.denied('select public.admin_shared_racks_privacy()'));
  perform test.su();

  -- ================================================================================================
  -- 2. An ARCHIVED rack: readable, bottles can come out, nothing goes in; when it SETTLES
  -- ================================================================================================
  perform test.as_user(1);
  t := test.pv_rack('Cupboard');
  perform test.pv_place(t, a2, 1, 1);
  perform test.rec('archiving a rack that holds a bottle: archived, not settled',
    public.shared_rack_set_archived(t, true) ->> 'outcome' = 'archived'
    and test.pv_val(format('select (archived_at is not null and settled_at is null)::text from private.shared_racks where id = %L', t)) = 'true');
  perform test.rec('an archived rack stays readable to its members, with the bottle in it',
    test.count_of(format('select 1 from public.shared_racks(%L)', t)) = 1
    and test.count_of(format('select 1 from public.shared_rack_bottles(%L)', t)) = 1
    and test.count_of(format('select 1 from public.shared_rack_events(%L)', t)) >= 2);
  perform test.rec('...no bottle can be put into it', test.pv_place(t, a3, 1, 2) = 'archived');
  perform test.rec('...no bottle can be moved in it', test.pv_move(t, test.pv_pl(a2), 1, 1, 1, 2) = 'archived');
  perform test.su();
  perform test.rec('...and the table itself refuses a placement into it, whoever writes',
    test.error_of(format('insert into private.shared_rack_placements (rack_id, loc_row, loc_col, bottle_id, owner_user_id, wine) values (%L, 1, 3, %L, %L, ''{}'')', t, a3, test.uid(1)))
      like '23514:shared_rack_archived%');
  perform test.as_user(1);
  perform test.rec('...the bottle can be taken out', test.pv_take_out(t, test.pv_pl(a2), 1, 1) = 'taken_out');
  perform test.rec('...and the last bottle out SETTLES the rack',
    test.pv_val(format('select (settled_at is not null and settled_at >= archived_at)::text from private.shared_racks where id = %L', t)) = 'true');
  perform test.rec('restoring it un-settles it',
    public.shared_rack_set_archived(t, false) ->> 'outcome' = 'restored'
    and test.pv_val(format('select (archived_at is null and settled_at is null)::text from private.shared_racks where id = %L', t)) = 'true');
  perform test.rec('archiving it empty settles it at once',
    public.shared_rack_set_archived(t, true) ->> 'outcome' = 'archived'
    and test.pv_val(format('select (settled_at is not null)::text from private.shared_racks where id = %L', t)) = 'true');
  -- the last bottle leaves from its household's side (which never takes the rack's lock): the retention settles it
  perform public.shared_rack_set_archived(t, false);
  perform test.pv_place(t, a2, 1, 1);
  perform public.shared_rack_set_archived(t, true);
  perform test.rec('setup: archived again with a bottle in it, not settled',
    test.pv_val(format('select (settled_at is null)::text from private.shared_racks where id = %L', t)) = 'true');
  perform test.rec('the household takes its bottle home (withdraw): that does not settle the rack yet',
    public.shared_rack_withdraw_bottle(a2) ->> 'outcome' = 'withdrawn'
    and test.pv_val(format('select (settled_at is null)::text from private.shared_racks where id = %L', t)) = 'true');
  perform test.su();
  j := private.shared_rack_retention();
  perform test.rec('...the next retention run settles it', (j ->> 'racks_settled')::int >= 1
    and test.pv_val(format('select (settled_at is not null)::text from private.shared_racks where id = %L', t)) = 'true');
  perform test.rec('...and a second run has nothing more to settle', (private.shared_rack_retention() ->> 'racks_settled')::int = 0);
  -- the purge clock starts when it settled, not when it was archived
  update private.shared_racks set archived_at = now() - interval '30 months', settled_at = now() - interval '1 month' where id = t;
  j := private.shared_rack_retention();
  perform test.rec('archived 30 months ago but settled a month ago: the rack stays', (j ->> 'racks')::int = 0
    and test.pv_count(format('select 1 from private.shared_racks where id = %L', t)) = 1);
  perform test.rec('...and its history cannot be deleted', test.error_of(format('delete from private.shared_rack_events where rack_id = %L', t)) like 'P0001:shared_rack_events_append_only%');
  update private.shared_racks set settled_at = now() - interval '25 months' where id = t;
  j := private.shared_rack_retention();
  perform test.rec('settled 25 months ago: the rack goes whole', (j ->> 'racks')::int = 1
    and test.pv_count(format('select 1 from private.shared_racks where id = %L', t)) = 0
    and test.pv_count(format('select 1 from private.shared_rack_events where rack_id = %L', t)) = 0
    and test.pv_count(format('select 1 from private.shared_rack_members where rack_id = %L', t)) = 0);
  perform test.rec('a settled time without an archive cannot exist',
    test.error_of(format('update private.shared_racks set settled_at = now() where id = %L', r)) like '23514:%');

  -- ================================================================================================
  -- 3. THE REMINDER: a bottle still in a rack archived for 12 months (computed, not stored)
  -- ================================================================================================
  perform test.as_user(1);
  u := test.pv_rack('Basement');
  perform test.rec('setup: Bob joins the Basement and puts a bottle there', test.pv_join(u, 2) = 'accepted');
  perform test.rec('...placed', test.pv_place(u, b3, 1, 1) = 'placed');
  perform test.as_user(1);
  perform public.shared_rack_set_archived(u, true);
  perform test.as_user(2);
  perform test.rec('archived recently: Bob''s bottle says when, and no reminder yet',
    test.count_of(format('select 1 from public.my_shared_rack_bottles() where bottle_id = %L and has_access and rack_archived_at is not null and not archived_long', b3)) = 1
    and test.count_of('select 1 from public.my_shared_rack_bottles() where archived_long') = 0);
  perform test.su();
  update private.shared_racks set archived_at = now() - interval '13 months' where id = u;
  perform test.as_user(2);
  perform test.rec('archived 13 months: the reminder is there for Bob''s bottle, and only for it',
    test.count_of(format('select 1 from public.my_shared_rack_bottles() where bottle_id = %L and archived_long', b3)) = 1
    and test.count_of('select 1 from public.my_shared_rack_bottles() where archived_long') = 1);
  perform test.rec('...after Bob leaves the rack, still there, without the rack''s name or date',
    public.shared_rack_leave(u) ->> 'outcome' = 'left'
    and test.count_of(format('select 1 from public.my_shared_rack_bottles() where bottle_id = %L and archived_long and not has_access and rack_name is null and rack_archived_at is null', b3)) = 1);
  perform test.su();
  perform test.rec('...nothing about it is stored: no row, no notice',
    test.pv_count($q$select 1 from information_schema.columns where table_schema = 'private' and column_name in ('archived_long', 'reminded_at')$q$) = 0);
  perform test.as_service();
  j := public.admin_shared_racks_privacy();
  perform test.rec('the operator counts racks archived 12 months with bottles, and the bottles',
    (j -> 'archivedWithBottles' ->> 'racks')::int = 1 and (j -> 'archivedWithBottles' ->> 'bottles')::int = 1);
  perform test.su();

  -- ================================================================================================
  -- 4. Opening a request
  -- ================================================================================================
  perform test.rec('a request needs a person and a right, and is not received in the future',
    test.error_of('select private.shared_rack_request_open(null, ''erasure'')') like '22023:%'
    and test.error_of(format('select private.shared_rack_request_open(%L, null)', test.uid(2))) like '22023:%'
    and test.error_of(format('select private.shared_rack_request_open(%L, ''forget_me'')', test.uid(2))) like '23514:%'
    and test.error_of(format('select private.shared_rack_request_open(%L, ''access'', null, now() + interval ''1 day'')', test.uid(2))) like '22023:%');
  q1 := private.shared_rack_request_open(test.uid(2), 'restriction', r, now() - interval '10 days');
  perform test.rec('a request is open and due a month after it was received',
    test.pv_val(format($q$select (status = 'open' and due_at = received_at + interval '1 month' and received_at < now() - interval '9 days' and decided_at is null and cutoff is null)::text from private.shared_rack_privacy_requests where id = %L$q$, q1)) = 'true');
  perform test.rec('...the register holds no free text and no contact details (its columns, all of them)',
    (select array_agg(column_name::text order by ordinal_position) from information_schema.columns
      where table_schema = 'private' and table_name = 'shared_rack_privacy_requests')
    = array['id', 'user_id', 'rack_id', 'kind', 'status', 'received_at', 'due_at', 'decided_at', 'closed_at', 'cutoff',
            'decided_by', 'closed_by', 'closed_reason', 'opened_by', 'verified_by', 'identity_verified_at',
            'extended_to', 'extension_reason']);
  perform test.as_service();
  j := public.admin_shared_racks_privacy();
  perform test.rec('the operator sees one open request, none past due, and when the nearest is due',
    (j -> 'requests' ->> 'open')::int = 1 and (j -> 'requests' ->> 'pastDue')::int = 0
    and (j -> 'requests' ->> 'nearestDue')::timestamptz > now());
  perform test.su();

  -- ================================================================================================
  -- 5. RESTRICTION (Bob, the Office): the others are not told who he was; nothing stored changes
  -- ================================================================================================
  n := test.pv_count(format('select 1 from private.shared_rack_events where rack_id = %L and %L in (actor_id, owner_id, subject_id)', r, test.uid(2)));
  perform test.as_user(3);
  m := test.count_of(format('select 1 from public.shared_rack_events(%L, null, 100)', r));
  perform test.rec('before: Cy reads Bob by name in the Office and finds his lines by filter',
    test.count_of(format($q$select 1 from public.shared_rack_events(%L, null, 100) where 'Bob' in (actor_name, owner_name, subject_name)$q$, r)) > 0
    and test.count_of(format('select 1 from public.shared_rack_events(%L, null, 100, p_actor => %L)', r, test.uid(2))) > 0);
  perform test.su();
  perform test.rec('the restriction is granted', test.decide(q1, true) ->> 'outcome' = 'granted');
  perform test.as_user(3);
  perform test.rec('...Cy reads every line still, and none says who Bob was',
    test.count_of(format('select 1 from public.shared_rack_events(%L, null, 100)', r)) = m
    and test.count_of(format($q$select 1 from public.shared_rack_events(%L, null, 100) where 'Bob' in (actor_name, owner_name, subject_name) or %L in (actor_id, owner_id, subject_id)$q$, r, test.uid(2))) = 0);
  perform test.rec('...the person filters find nothing of his',
    test.count_of(format('select 1 from public.shared_rack_events(%L, null, 100, p_actor => %L)', r, test.uid(2))) = 0
    and test.count_of(format('select 1 from public.shared_rack_events(%L, null, 100, p_owner => %L)', r, test.uid(2))) = 0);
  perform test.rec('...who put his bottle there is not said; whose it is still is (it stands there)',
    test.count_of(format($q$select 1 from public.shared_rack_bottles(%L) where owner_name = 'Bob' and placed_by_name is null$q$, r)) = 1);
  perform test.as_user(2);
  perform test.rec('...Bob himself still reads his own name', test.count_of(format($q$select 1 from public.shared_rack_events(%L, null, 100) where actor_name = 'Bob'$q$, r)) > 0);
  perform test.as_user(1);
  perform test.rec('...only in the rack it is for: Ann still reads Bob in the Hall',
    test.count_of(format($q$select 1 from public.shared_rack_events(%L, null, 100) where actor_name = 'Bob'$q$, s)) > 0);
  perform test.su();
  perform test.rec('...not one stored line changed', test.pv_count(format('select 1 from private.shared_rack_events where rack_id = %L and %L in (actor_id, owner_id, subject_id)', r, test.uid(2))) = n);
  perform test.rec('closing it lifts it', test.close(q1) ->> 'outcome' = 'closed');
  perform test.as_user(3);
  perform test.rec('...Cy reads Bob by name again', test.count_of(format($q$select 1 from public.shared_rack_events(%L, null, 100) where 'Bob' in (actor_name, owner_name, subject_name)$q$, r)) > 0);
  perform test.su();
  perform test.rec('state changes are idempotent: deciding or closing a closed request again changes nothing',
    test.decide(q1, true) ->> 'outcome' = 'already_closed'
    and test.close(q1) ->> 'outcome' = 'already_closed'
    and test.decide(gen_random_uuid(), true) ->> 'outcome' = 'not_found');

  -- ================================================================================================
  -- 6. RECTIFICATION (Bob): every snapshot of his name becomes what he is called now, and only that
  -- ================================================================================================
  perform test.as_user(2);
  update public.profiles set display_name = 'Robert' where id = auth.uid();
  perform test.su();
  perform test.rec('setup: his lines still carry the name he had', test.pv_count(format($q$select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id) and 'Bob' in (actor_name, owner_name, subject_name)$q$, test.uid(2))) > 0
    and test.pv_count(format($q$select 1 from private.shared_rack_placements where owner_user_id = %L and owner_name = 'Bob'$q$, test.uid(2))) = 3);
  q2 := private.shared_rack_request_open(test.uid(2), 'rectification');
  j := test.decide(q2, true);
  perform test.rec('rectification granted: his lines and his standing bottles carry his name now',
    j ->> 'outcome' = 'granted' and (j ->> 'history_lines')::int > 0 and (j ->> 'placements')::int = 3);
  perform test.rec('...no line that points at him says ''Bob'' any more, and every one says ''Robert''',
    test.pv_count(format($q$select 1 from private.shared_rack_events where (actor_id = %1$L and actor_name is distinct from 'Robert') or (owner_id = %1$L and owner_name is distinct from 'Robert') or (subject_id = %1$L and subject_name is distinct from 'Robert')$q$, test.uid(2))) = 0
    and test.pv_count(format($q$select 1 from private.shared_rack_placements where owner_user_id = %L and owner_name = 'Robert'$q$, test.uid(2))) = 3);
  perform test.rec('...a second resync finds nothing to change', private.shared_rack_resync_names(test.uid(2)) = '{"history_lines": 0, "placements": 0}'::jsonb);
  perform test.close(q2);

  -- ================================================================================================
  -- 7. ERASURE while staying (Cy, the Office): the lines up to the cutoff forget her; she stays a member
  -- ================================================================================================
  q3 := private.shared_rack_request_open(test.uid(3), 'erasure', r);
  j := test.decide(q3, true);
  perform test.rec('erasure granted: her lines of the Office no longer say who she was',
    j ->> 'outcome' = 'granted' and (j ->> 'history_lines')::int >= 2
    and test.pv_count(format('select 1 from private.shared_rack_events where rack_id = %L and %L in (actor_id, owner_id, subject_id)', r, test.uid(3))) = 0
    and test.pv_count(format($q$select 1 from private.shared_rack_events where rack_id = %L and 'Cy' in (actor_name, owner_name, subject_name)$q$, r)) = 0);
  perform test.rec('...the cutoff is recorded, and she is still an active member (no right ends a membership)',
    test.pv_val(format('select (cutoff is not null and cutoff <= clock_timestamp())::text from private.shared_rack_privacy_requests where id = %L', q3)) = 'true'
    and test.pv_count(format($q$select 1 from private.shared_rack_members where rack_id = %L and user_id = %L and status = 'active'$q$, r, test.uid(3))) = 1);
  perform test.rec('...her bottle still stands under her name (operational: whose to hand back)',
    test.pv_count(format($q$select 1 from private.shared_rack_placements where bottle_id = %L and owner_user_id = %L and owner_name = 'Cy' and placed_by is null$q$, c1, test.uid(3))) = 1);
  perform test.as_user(3);
  perform test.rec('...what she does from now on is named again', test.pv_move(r, test.pv_pl(c1), 1, 3, 1, 4) = 'moved');
  perform test.su();
  perform test.rec('...that new line names her', test.pv_count(format($q$select 1 from private.shared_rack_events where rack_id = %L and event_type = 'bottle_moved' and actor_id = %L and actor_name = 'Cy'$q$, r, test.uid(3))) = 1);

  -- ================================================================================================
  -- 8. OBJECTION upheld (Bob, every rack): the past forgets him and no new line names him while it holds
  -- ================================================================================================
  q4 := private.shared_rack_request_open(test.uid(2), 'objection');
  j := test.decide(q4, true);
  perform test.rec('objection granted: no line of any rack names Bob',
    j ->> 'outcome' = 'granted'
    and test.pv_count(format('select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id)', test.uid(2))) = 0
    and test.pv_count($q$select 1 from private.shared_rack_events where 'Robert' in (actor_name, owner_name, subject_name)$q$) = 0);
  perform test.as_user(2);
  perform test.rec('...he stays in both racks and keeps working in them', test.pv_move(r, test.pv_pl(b1), 1, 2, 3, 2) = 'moved'
    and test.pv_place(s, b4, 2, 2) = 'placed');
  perform test.su();
  perform test.rec('...what he does now is not named: no actor, no owner, no ''placed by''',
    test.pv_count(format($q$select 1 from private.shared_rack_events where occurred_at > (select cutoff from private.shared_rack_privacy_requests where id = %L)$q$, q4)) = 2
    and test.pv_count(format($q$select 1 from private.shared_rack_events where occurred_at > (select cutoff from private.shared_rack_privacy_requests where id = %L) and event_type in ('bottle_moved', 'bottle_placed') and placement_id in (%L, %L) and actor_id is null and owner_id is null and actor_name is null and owner_name is null$q$, q4, test.pv_pl(b1), test.pv_pl(b4))) = 2
    and test.pv_count(format('select 1 from private.shared_rack_placements where bottle_id = %L and placed_by is null', b4)) = 1);
  perform test.rec('...his bottles are still his (the placement keeps its owner)',
    test.pv_count(format('select 1 from private.shared_rack_placements where owner_user_id = %L', test.uid(2))) = 4);
  perform test.as_user(2);
  perform test.rec('...the cost, as the notice says: his own export has no lines of these racks',
    jsonb_array_length(test.my_history()) = 0
    and jsonb_array_length(public.my_shared_rack_export() -> 'requests') = 3);
  perform test.su();
  perform test.rec('closing the objection (withdrawn) ends it', test.close(q4) ->> 'outcome' = 'closed');
  perform test.as_user(2);
  perform test.rec('...he is named again from then on', test.pv_move(r, test.pv_pl(b1), 3, 2, 3, 3) = 'moved');
  perform test.su();
  perform test.rec('...in that new line', test.pv_count(format($q$select 1 from private.shared_rack_events where rack_id = %L and event_type = 'bottle_moved' and actor_id = %L and to_col = 3 and to_row = 3$q$, r, test.uid(2))) = 1);

  -- ================================================================================================
  -- 9. ACCESS and PORTABILITY, refusals, and the rest of the states
  -- ================================================================================================
  q5 := private.shared_rack_request_open(test.uid(3), 'access');
  j := test.decide(q5, true);
  perform test.rec('access granted: the answer is her own export (no copy of it in the register''s answer); the operator''s break-glass export is the same document, whole',
    j = '{"outcome": "granted"}'::jsonb
    and jsonb_typeof(private.shared_rack_export(test.uid(3)) -> 'memberships') = 'array'
    and jsonb_array_length(private.shared_rack_export(test.uid(3)) -> 'history')
        = test.pv_count(format('select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id)', test.uid(3))));
  q6 := private.shared_rack_request_open(test.uid(3), 'portability');
  perform test.rec('a request can be refused, once', test.decide(q6, false) ->> 'outcome' = 'refused'
    and test.decide(q6, true) ->> 'outcome' = 'already_refused'
    and test.close(q6) ->> 'outcome' = 'already_refused');
  q7 := private.shared_rack_request_open(test.uid(3), 'objection', s);
  perform test.rec('an open request cannot be closed before it is decided', test.close(q7) ->> 'outcome' = 'not_decided');
  perform test.rec('...and the states hold together in the table itself (its own guard, for every role)',
    test.error_of(format('update private.shared_rack_privacy_requests set status = ''closed'' where id = %L', q7)) like 'P0001:%'
    and test.error_of(format('update private.shared_rack_privacy_requests set cutoff = now() where id = %L', q5)) like 'P0001:%');

  -- ================================================================================================
  -- 10. The red team: the exceptions behind the rights prove themselves, and nothing else passes
  -- ================================================================================================
  perform test.rec('an active member''s reference cannot be cleared without a granted erasure or objection',
    test.error_of(format('update private.shared_rack_events set actor_id = null where rack_id = %L and actor_id = %L', r, test.uid(1))) like 'P0001:%');
  q8 := private.shared_rack_request_open(test.uid(1), 'objection', r);
  perform test.rec('...an OPEN objection (Ann, the Office) opens nothing',
    test.error_of(format('update private.shared_rack_events set actor_id = null where rack_id = %L and actor_id = %L', r, test.uid(1))) like 'P0001:%');
  q9 := private.shared_rack_request_open(test.uid(1), 'erasure', s);
  perform test.decide(q9, true);
  perform test.rec('...a GRANTED erasure for the Hall clears Ann there and opens nothing in the Office',
    test.pv_count(format('select 1 from private.shared_rack_events where rack_id = %L and %L in (actor_id, owner_id, subject_id)', s, test.uid(1))) = 0
    and test.pv_count(format('select 1 from private.shared_rack_events where rack_id = %L and actor_id = %L', r, test.uid(1))) > 0
    and test.error_of(format('update private.shared_rack_events set actor_id = null where rack_id = %L and actor_id = %L', r, test.uid(1))) like 'P0001:%');
  perform test.rec('...a line written after an erasure''s cutoff (Cy''s move) stays hers',
    test.error_of(format('update private.shared_rack_events set actor_id = null where rack_id = %L and actor_id = %L', r, test.uid(3))) like 'P0001:%');
  perform test.rec('...a CLOSED objection (Bob) opens nothing any more',
    test.error_of(format('update private.shared_rack_events set actor_id = null where actor_id = %L', test.uid(2))) like 'P0001:%');
  perform test.rec('a name cannot be rewritten to anything but what the person is called now',
    test.error_of(format($q$update private.shared_rack_events set actor_name = 'Mallory' where actor_id = %L$q$, test.uid(1))) like 'P0001:%'
    and test.error_of(format($q$update private.shared_rack_events set actor_name = null where actor_id = %L$q$, test.uid(1))) like 'P0001:%');
  perform test.rec('...nor be given to a line that names nobody',
    test.error_of($q$update private.shared_rack_events set actor_name = 'Ann' where actor_id is null and actor_name is null$q$) like 'P0001:%');
  perform test.rec('...nor change together with anything else',
    test.error_of(format($q$update private.shared_rack_events set actor_name = 'Ann', to_row = to_row + 1 where actor_id = %L and to_row is not null$q$, test.uid(1))) like 'P0001:%');
  update public.profiles set display_name = 'Annie' where id = test.uid(1);
  perform test.rec('...the exact current name passes (the resync''s own update)',
    test.error_of(format($q$update private.shared_rack_events set actor_name = 'Annie' where actor_id = %L$q$, test.uid(1))) = ''
    and test.pv_count(format($q$select 1 from private.shared_rack_events where actor_id = %L and actor_name <> 'Annie'$q$, test.uid(1))) = 0);
  perform test.rec('...and a pointer to the person cannot move to someone else under it',
    test.error_of(format($q$update private.shared_rack_events set actor_id = %L, actor_name = 'Dee' where actor_id = %L$q$, test.uid(4), test.uid(1))) like 'P0001:%');

  -- ================================================================================================
  -- 11. A person's own cellar is never touched: leaving, removal, the operator's removal, the retention
  -- ================================================================================================
  perform test.rec('after restriction, rectification, erasure and objection, the cellars are as they were',
    hb = test.pv_private_hash());
  perform test.as_user(3);
  perform public.shared_rack_leave(r);
  perform test.as_user(1);
  perform public.shared_rack_remove_member(s, test.uid(2));
  perform test.su();
  perform test.rec('...after a leave and a removal too', hb = test.pv_private_hash());
  perform private.shared_rack_remove_person(test.uid(2));
  perform test.rec('...after the operator''s removal too', hb = test.pv_private_hash());
  set local session_replication_role = replica;
  update private.shared_rack_events set occurred_at = occurred_at - interval '37 months';
  update private.shared_rack_members set ended_at = ended_at - interval '13 months' where status <> 'active';
  set local session_replication_role = origin;
  -- Cy's access request (q5) is granted and not closed: a LEGAL HOLD. The retention leaves what names her as it is
  n := test.pv_count(format('select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id)', test.uid(3)));
  j := private.shared_rack_retention();
  perform test.rec('under a legal hold (an access request granted, not closed) the retention ages none of her lines and keeps her ended membership',
    n > 0 and test.pv_count(format('select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id)', test.uid(3))) = n
    and test.pv_count(format($q$select 1 from private.shared_rack_members where user_id = %L and status <> 'active'$q$, test.uid(3))) = 1);
  perform test.rec('...closing the request applies it at once, in the same transaction',
    test.close(q5) ->> 'outcome' = 'closed'
    and test.pv_count(format('select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id)', test.uid(3))) = 0);
  j := private.shared_rack_retention();
  perform test.rec('...after the retention anonymised every line and deleted the ended memberships too',
    (j ->> 'history_lines')::int > 0 and (j ->> 'memberships')::int > 0
    and test.pv_count('select 1 from private.shared_rack_events where actor_id is not null or owner_id is not null or subject_id is not null or bottle_id is not null') = 0
    and hb = test.pv_private_hash());
  perform test.rec('...the private bottle still has its price, shop and note',
    test.pv_count(format($q$select 1 from public.bottles where id = %L and purchase_price_cents = 4321 and purchased_from = 'PRIVATESHOP' and notes = 'PRIVATENOTE'$q$, b1)) = 1
    and test.pv_count($q$select 1 from public.tastings where note = 'PRIVATETASTING' and score = 4$q$) = 1);

  -- ================================================================================================
  -- 12. The retention keeps the register and its own run log short; the operator's counts say no names
  -- ================================================================================================
  -- (time is moved by hand, past the register's own guard: it refuses every change of a date)
  set local session_replication_role = replica;
  update private.shared_rack_privacy_requests set closed_at = now() - interval '25 months', decided_at = now() - interval '25 months' where id = q1;
  update private.shared_rack_privacy_requests set closed_at = now() - interval '23 months', decided_at = now() - interval '23 months' where id = q2;
  update private.shared_rack_privacy_requests set decided_at = now() - interval '25 months' where id = q6;
  update private.shared_rack_privacy_requests set received_at = now() - interval '30 months', due_at = now() - interval '29 months' where id = q7;
  set local session_replication_role = origin;
  perform test.as_service();
  j := public.admin_shared_racks_privacy();
  perform test.rec('the operator sees the overdue requests and the open one past due',
    (j -> 'overdue' ->> 'requests')::int = 2 and (j -> 'requests' ->> 'pastDue')::int = 1);
  perform test.su();
  n := test.pv_count('select 1 from private.shared_rack_retention_runs');
  insert into private.shared_rack_retention_runs (ran_at, invitations, memberships, history_lines, racks_settled, racks, requests)
    values (now() - interval '91 days', 0, 0, 0, 0, 0, 0);
  j := private.shared_rack_retention();
  perform test.rec('a request closed or refused 24 months ago goes; a younger one and an open one stay',
    (j ->> 'requests')::int = 2
    and test.pv_count(format('select 1 from private.shared_rack_privacy_requests where id in (%L, %L)', q1, q6)) = 0
    and test.pv_count(format('select 1 from private.shared_rack_privacy_requests where id in (%L, %L, %L)', q2, q7, q5)) = 3);
  perform test.rec('each run writes its counts, and a run older than 90 days goes',
    test.pv_count('select 1 from private.shared_rack_retention_runs') = n + 1
    and test.pv_count($q$select 1 from private.shared_rack_retention_runs where ran_at < now() - interval '90 days'$q$) = 0);
  perform test.rec('...the run log holds counts only (its columns, all of them)',
    (select array_agg(column_name::text order by ordinal_position) from information_schema.columns
      where table_schema = 'private' and table_name = 'shared_rack_retention_runs')
    = array['id', 'ran_at', 'invitations', 'memberships', 'history_lines', 'racks_settled', 'racks', 'requests',
            'requests_closed']);
  perform test.as_service();
  j := public.admin_shared_racks_privacy();
  perform test.rec('the operator''s view: the last run with its counts, nothing overdue',
    (j -> 'lastRun') ? 'ranAt' and (j -> 'lastRun' ->> 'requests')::int = 2 and (j ->> 'runs90d')::int >= 1
    and (select bool_and(value::text = '0') from jsonb_each(j -> 'overdue')));
  perform test.rec('...and not one id, rack name or person''s name in it',
    j::text !~ '[0-9a-f]{8}-[0-9a-f]{4}-' and j::text !~* '(office|hall|basement|cupboard|ann|bob|robert|cy|dee)');
  perform test.su();
end $$;
rollback;
