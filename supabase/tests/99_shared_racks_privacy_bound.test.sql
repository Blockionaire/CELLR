-- Shared racks (0066), privacy after review run 11: the BOUND of the legal hold (private.shared_rack_hold_ends), a
-- held former member read as masked, the system's closing of an expired hold, the operator's view of holds, the
-- register's rules for who decides and closes, who registered and verified, and the moments of a restricted person
-- (the member list, the bottles, the invitations). ADR-010 §15.2 to §15.6.
-- People: 1 Ann (owner), 2 Bob, 3 Cy, 4 Dee, 5 Eve (members in turn), 6 Fay (an admin account).
begin;

create function test.bd_count(q text) returns bigint language plpgsql security definer as $$
declare n bigint;
begin
  execute 'select count(*) from (' || q || ') s' into n;
  return n;
end $$;
create function test.bd_val(q text) returns text language plpgsql security definer as $$
declare t text;
begin
  execute q into t;
  return t;
end $$;
create function test.bd_join(rack uuid, who int) returns text language plpgsql as $$
declare inv uuid;
begin
  perform test.as_user(1);
  inv := (public.shared_rack_invite(rack, test.uid(who)) ->> 'invitation_id')::uuid;
  perform test.as_user(who);
  return public.shared_rack_respond_invitation(inv, true) ->> 'outcome';
end $$;
-- move a request's clock back by `by` (received, due, decided, extension), as if that much time had passed
create function test.bd_age(q uuid, by interval) returns void language plpgsql as $$
begin
  set local session_replication_role = replica;
  update private.shared_rack_privacy_requests
     set received_at = received_at - by, due_at = due_at - by, decided_at = decided_at - by,
         extended_to = extended_to - by, identity_verified_at = identity_verified_at - by
   where id = q;
  set local session_replication_role = origin;
end $$;
grant execute on all functions in schema test to public;

do $$
declare
  h uuid[] := '{}'; cp uuid; cw uuid; v uuid; r uuid; r2 uuid; b2 uuid; b4 uuid; pl uuid; inv uuid;
  q uuid; q2 uuid; q3 uuid; j jsonb; n bigint; m bigint; t text; ok boolean; ok2 boolean;
begin
  perform test.mk_users(6);
  for i in 1..5 loop
    perform test.as_user(i);
    h := h || public.create_household('Home ' || i);
    update public.profiles set display_name = (array['Ann', 'Bob', 'Cy', 'Dee', 'Eve'])[i] where id = auth.uid();
  end loop;
  perform test.su();
  update public.profiles set handle = 'eve_cellar' where id = test.uid(5);
  perform test.as_service();
  insert into public.producers (name, status, origin) values ('Bound Estate', 'canonical', 'verified') returning id into cp;
  insert into public.wines (producer_id, name, wine_type, status, origin)
    values (cp, 'Bound Red', 'red', 'canonical', 'verified') returning id into cw;
  insert into public.wine_vintages (wine_id, year) values (cw, 2018) returning id into v;
  perform test.su();
  insert into public.bottles (household_id, vintage_id) values (h[2], v) returning id into b2;
  insert into public.bottles (household_id, vintage_id) values (h[4], v) returning id into b4;

  perform test.as_user(1);
  r := (public.shared_rack_create('Bound rack', 'rack', 'rack_classic', 'depth', 4::smallint, 4::smallint, 1::smallint, null) ->> 'rack_id')::uuid;
  perform test.rec('setup: Bob, Cy and Dee join',
    test.bd_join(r, 2) = 'accepted' and test.bd_join(r, 3) = 'accepted' and test.bd_join(r, 4) = 'accepted');
  perform test.as_user(2);
  pl := (public.shared_rack_place(r, b2, 1::smallint, 1::smallint, 1::smallint) ->> 'placement_id')::uuid;
  perform test.as_user(3);
  perform public.shared_rack_move(r, pl, 1::smallint, 1::smallint, 1::smallint, 2::smallint, 2::smallint, 1::smallint);
  perform test.as_user(2);
  perform public.shared_rack_take_out(r, pl, 2::smallint, 2::smallint, 1::smallint);

  -- ================================================================================================
  -- 1. A granted access request holds 30 days; meanwhile the others read the held leaver as masked (M-A a, c)
  -- ================================================================================================
  perform test.su();
  q := private.shared_rack_request_open(test.uid(2), 'access');
  perform test.decide(q, true);
  perform test.as_user(2);
  perform test.rec('Bob, with his access request granted, leaves', public.shared_rack_leave(r) ->> 'outcome' = 'left');
  perform test.su();
  n := test.bd_count(format('select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id)', test.uid(2)));
  perform test.rec('...his lines still name him in what is stored (the answer covers them)', n >= 3);
  perform test.as_user(1);
  m := (select count(*) from public.shared_rack_events(r, p_limit => 100) e
         where test.uid(2) in (e.actor_id, e.owner_id, e.subject_id) or 'Bob' in (e.actor_name, e.owner_name, e.subject_name));
  t := (select string_agg(distinct to_char(e.occurred_at, 'SS.US'), ',') from public.shared_rack_events(r, p_limit => 100) e
         where e.placement_id = pl);
  perform test.rec('...the remaining members read him as masked: no id, no name, the moments of his lines to the minute',
    m = 0 and t = '00.000000');
  perform test.as_user(2);
  perform test.rec('...his own export has every line of his (and the limit is lifted for the window)',
    jsonb_array_length(public.my_shared_rack_export(1) -> 'history') = n);
  perform test.as_service();
  j := public.admin_shared_racks_privacy() -> 'requests' -> 'holds';
  perform test.rec('the operator''s view counts the hold and its age in days', (j ->> 'active')::int = 1 and (j ->> 'oldestDays')::int = 0);
  perform test.su();
  perform test.bd_age(q, interval '29 days');
  ok := private.shared_rack_held(test.uid(2));
  perform test.bd_age(q, interval '2 days');
  ok2 := private.shared_rack_held(test.uid(2));
  perform test.rec('the hold of a granted access request ends 30 days after the decision (day 29 held, day 31 not)',
    ok and not ok2);
  perform test.as_user(2);
  perform test.rec('...and the export''s limit with it (one bound for both)',
    (public.my_shared_rack_export(1) ->> 'history_truncated')::boolean);
  perform test.su();
  j := private.shared_rack_retention();
  perform test.rec('the next run closes the request as expired, by nobody, and applies what was held',
    (j ->> 'requests_closed')::int = 1
    and test.bd_val(format('select concat_ws(''/'', status, coalesce(closed_by::text, ''-''), closed_reason, (closed_at is not null)::text) from private.shared_rack_privacy_requests where id = %L', q)) = 'closed/-/expired/true'
    and test.bd_count(format('select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id)', test.uid(2))) = 0);
  perform test.as_service();
  perform test.rec('...the run says so to the operator, and no hold is left',
    (public.admin_shared_racks_privacy() -> 'lastRun' ->> 'requestsClosed')::int = 1
    and (public.admin_shared_racks_privacy() -> 'requests' -> 'holds' ->> 'active')::int = 0
    and public.admin_shared_racks_privacy() -> 'requests' -> 'holds' -> 'oldestDays' = 'null'::jsonb);
  perform test.as_user(2);
  perform test.rec('...and his own export says how his request was closed',
    (select bool_or(x ->> 'closed_reason' = 'expired') from jsonb_array_elements(public.my_shared_rack_export(1) -> 'requests') x));
  perform test.su();

  -- the system's closing is proved from the row: never before the bound, never with an admin, never for another kind
  q2 := private.shared_rack_request_open(test.uid(3), 'portability');
  perform test.decide(q2, true);
  perform test.rec('the register refuses the system''s closing before the bound, a closing without an admin, and an expiry with one',
    test.error_of(format($x$update private.shared_rack_privacy_requests set status = 'closed', closed_reason = 'expired' where id = %L$x$, q2)) like 'P0001:%'
    and test.error_of(format($x$update private.shared_rack_privacy_requests set status = 'closed' where id = %L$x$, q2)) like 'P0001:%'
    and test.error_of(format($x$update private.shared_rack_privacy_requests set status = 'closed', closed_reason = 'expired', closed_by = %L where id = %L$x$, test.admin_id(), q2)) like 'P0001:%');
  perform test.bd_age(q2, interval '31 days');
  perform test.rec('...and allows it, by nobody, once the bound has passed',
    test.error_of(format($x$update private.shared_rack_privacy_requests set status = 'closed', closed_reason = 'expired' where id = %L$x$, q2)) = '');
  q3 := private.shared_rack_request_open(test.uid(1), 'erasure');
  perform test.decide(q3, true);
  perform test.bd_age(q3, interval '40 days');
  perform test.rec('...but not for an erasure (it holds nothing): its closing names an admin',
    test.error_of(format($x$update private.shared_rack_privacy_requests set status = 'closed', closed_reason = 'expired' where id = %L$x$, q3)) like 'P0001:%');
  perform test.as_service();
  perform test.rec('the operator''s view: a granted request not closed 32 days after its decision is overdue',
    (public.admin_shared_racks_privacy() -> 'requests' ->> 'grantedOverdue')::int = 1);
  perform test.su();
  perform test.close(q3);

  -- ================================================================================================
  -- 2. An open request holds until its answer date plus 7 days; then the hold lapses, the request stays open (M-A a)
  -- ================================================================================================
  q := private.shared_rack_request_open(test.uid(4), 'rectification', null, now() - interval '1 month 6 days');
  ok := private.shared_rack_held(test.uid(4));
  perform test.bd_age(q, interval '2 days');
  ok2 := private.shared_rack_held(test.uid(4));
  perform test.rec('an open request holds until its answer date + 7 days of grace (day 6 past due held, day 8 not)',
    ok and not ok2);
  perform test.as_service();
  perform test.rec('...it stays open and counts as past due',
    (public.admin_shared_racks_privacy() -> 'requests' ->> 'pastDue')::int >= 1);
  perform test.su();
  perform private.shared_rack_request_extend(q, 'complexity', 1);
  perform test.rec('an extension moves the bound with the answer date', private.shared_rack_held(test.uid(4)));
  perform test.bd_age(q, interval '1 month');
  perform test.rec('...and it lapses past the extension + 7 days', not private.shared_rack_held(test.uid(4)));
  perform test.as_user(4);
  perform public.shared_rack_leave(r);
  perform test.su();
  perform test.rec('a departure past the bound clears at once, the request still open',
    test.bd_count(format('select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id)', test.uid(4))) = 0
    and test.bd_val(format('select status from private.shared_rack_privacy_requests where id = %L', q)) = 'open');
  perform test.decide(q, false);

  -- ================================================================================================
  -- 3. A granted rectification holds no more: the resync answered it, and what it held is applied at the grant
  -- ================================================================================================
  q := private.shared_rack_request_open(test.uid(3), 'rectification');
  perform test.as_user(3);
  perform public.shared_rack_leave(r);
  perform test.su();
  n := test.bd_count(format('select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id)', test.uid(3)));
  j := test.decide(q, true);
  perform test.rec('an open rectification holds Cy''s lines; its grant ends the hold and clears them in the same step',
    n > 0 and j ->> 'outcome' = 'granted' and not private.shared_rack_held(test.uid(3))
    and test.bd_count(format('select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id)', test.uid(3))) = 0);
  perform test.close(q);

  -- ================================================================================================
  -- 4. E's 37 months, with the request's clock moved too: the retention converges after the bound
  -- ================================================================================================
  perform test.as_user(1);
  r2 := (public.shared_rack_create('Old rack', 'rack', 'rack_classic', 'depth', 3::smallint, 3::smallint, 1::smallint, null) ->> 'rack_id')::uuid;
  perform test.rec('setup: Eve joins the old rack', test.bd_join(r2, 5) = 'accepted');
  perform test.su();
  q := private.shared_rack_request_open(test.uid(5), 'access');
  perform test.decide(q, true);
  perform test.as_user(5); perform public.shared_rack_leave(r2);
  perform test.as_user(1); perform public.shared_rack_set_archived(r2, true);
  perform test.su();
  set local session_replication_role = replica;
  update private.shared_racks set archived_at = now() - interval '40 months', settled_at = now() - interval '30 months' where id = r2;
  update private.shared_rack_events set occurred_at = occurred_at - interval '37 months' where rack_id = r2;
  update private.shared_rack_members set ended_at = ended_at - interval '37 months', joined_at = joined_at - interval '38 months'
   where rack_id = r2 and status <> 'active';
  set local session_replication_role = origin;
  insert into private.rate_events (user_id, bucket, at) values (test.uid(5), 'shared_rack_write', now() - interval '37 months');
  j := private.shared_rack_retention();
  perform test.rec('within the bound the hold keeps it all (at most 36 months + the bound)',
    exists (select 1 from private.shared_racks where id = r2)
    and test.bd_count(format('select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id)', test.uid(5))) > 0);
  perform test.bd_age(q, interval '37 months');
  for i in 1..3 loop j := private.shared_rack_retention(); end loop;
  perform test.rec('after the bound: the request closed as expired, nothing names anyone, the rack, the membership and the counts gone',
    test.bd_val(format('select closed_reason from private.shared_rack_privacy_requests where id = %L', q)) = 'expired'
    and not exists (select 1 from private.shared_racks where id = r2)
    and not exists (select 1 from private.shared_rack_events where rack_id = r2)
    and not exists (select 1 from private.shared_rack_members where rack_id = r2)
    and not exists (select 1 from private.rate_events where user_id = test.uid(5) and at < now() - interval '36 months'));

  -- ================================================================================================
  -- 5. A restricted person's moments: not in the member list, to the day on bottles and invitations (m-A)
  -- ================================================================================================
  perform test.rec('setup: Dee comes back', test.bd_join(r, 4) = 'accepted');
  perform test.as_user(4);
  pl := (public.shared_rack_place(r, b4, 3::smallint, 3::smallint, 1::smallint) ->> 'placement_id')::uuid;
  perform test.su();
  q := private.shared_rack_request_open(test.uid(4), 'restriction');
  perform test.decide(q, true);
  perform test.as_user(1);
  perform test.rec('the member list gives no joining moment for her (and sorts her by name, not by it)',
    (select joined_at from public.shared_rack_members(r) where user_id = test.uid(4)) is null);
  perform test.rec('her bottle''s placed and moved moments are the day (UTC) only',
    (select placed_at = date_trunc('day', placed_at, 'UTC') from public.shared_rack_bottles(r) where placement_id = pl));
  perform test.rec('her invitation''s moments are the day only',
    (select bool_and(created_at = date_trunc('day', created_at, 'UTC')
                     and (responded_at is null or responded_at = date_trunc('day', responded_at, 'UTC')))
       from public.shared_rack_invitations(r) where invited_user_id = test.uid(4)));
  perform test.as_user(4);
  perform test.rec('...to herself, the member list still says when she joined',
    (select joined_at from public.shared_rack_members(r) where user_id = test.uid(4)) is not null);
  perform test.su();
  perform test.close(q);

  -- ================================================================================================
  -- 6. Who decides, closes, registers and verifies (m-B, m-D)
  -- ================================================================================================
  q := private.shared_rack_request_open(test.uid(1), 'objection');
  perform test.rec('a decision without an admin is refused, and a grant before the identity is verified',
    test.error_of(format('select private.shared_rack_request_decide(%L, false)', q)) like '22023:admin_required%'
    and private.shared_rack_request_decide(q, true, test.admin_id()) ->> 'outcome' = 'not_verified');
  perform test.rec('...and the register itself refuses both, whoever writes it',
    test.error_of(format($x$update private.shared_rack_privacy_requests set status = 'refused', decided_at = now() where id = %L$x$, q)) like 'P0001:%'
    and test.error_of(format($x$update private.shared_rack_privacy_requests set status = 'granted', decided_at = now(), decided_by = %L where id = %L$x$, test.admin_id(), q)) like 'P0001:%');
  perform test.rec('...a refusal needs no verified identity (it may be refused because it could not be)',
    private.shared_rack_request_decide(q, false, test.admin_id()) ->> 'outcome' = 'refused');
  q := private.shared_rack_request_open(test.uid(1), 'erasure');
  perform test.decide(q, true);
  perform test.rec('a closing without an admin is refused (by the function and by the register)',
    test.error_of(format('select private.shared_rack_request_close(%L)', q)) like '22023:admin_required%'
    and test.error_of(format($x$update private.shared_rack_privacy_requests set status = 'closed', closed_at = now() where id = %L$x$, q)) like 'P0001:%');
  perform test.close(q);
  perform test.as_service();
  q := (public.admin_shared_rack_request_open(test.uid(6), 'eve_cellar', 'access') ->> 'id')::uuid;
  perform public.admin_shared_rack_request_verify(test.uid(6), q);
  perform test.su();
  perform test.rec('the portal records who registered and who verified',
    test.bd_val(format('select (opened_by = %L and verified_by = %L)::text from private.shared_rack_privacy_requests where id = %L', test.uid(6), test.uid(6), q)) = 'true');
  perform test.rec('...and who registered never changes; who verified changes only with the verification',
    test.error_of(format('update private.shared_rack_privacy_requests set opened_by = null where id = %L', q)) like 'P0001:%'
    and test.error_of(format('update private.shared_rack_privacy_requests set verified_by = %L where id = %L', test.uid(1), q)) like 'P0001:%');
end $$;
rollback;
