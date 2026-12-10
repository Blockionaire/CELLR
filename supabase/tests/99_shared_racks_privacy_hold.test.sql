-- Shared racks (0066), privacy after review run 10 (owner decisions of 2026-12-06, ADR-010 §15): what a departure
-- leaves that could point back at the person (the bottle's id, the placement of a finished stay, the membership row's
-- moments, accepted invitations, the counts of private.rate_events), the LEGAL HOLD of an access, portability or
-- rectification request against leaving and the retention, the hourly sweep that clears what was held or missed, the
-- requests register's own guard, the admin portal's wrappers (service role only), the restriction's minute precision,
-- the export's invitations, an operator's removal that reads as a leave, and the account's deletion taking its requests.
-- People: 1 Ann (owner), 2 Bob, 3 Cy, 4 Dee (members), 5 Eve (invited, says no), 6 Fay (an admin account).
begin;

create function test.hd_count(q text) returns bigint language plpgsql security definer as $$
declare n bigint;
begin
  execute 'select count(*) from (' || q || ') s' into n;
  return n;
end $$;
create function test.hd_val(q text) returns text language plpgsql security definer as $$
declare t text;
begin
  execute q into t;
  return t;
end $$;
create function test.hd_place(rack uuid, bottle uuid, r int, c int) returns uuid language sql as
  $$ select (public.shared_rack_place(rack, bottle, r::smallint, c::smallint, 1::smallint) ->> 'placement_id')::uuid $$;
create function test.hd_join(rack uuid, who int) returns text language plpgsql as $$
declare inv uuid;
begin
  perform test.as_user(1);
  inv := (public.shared_rack_invite(rack, test.uid(who)) ->> 'invitation_id')::uuid;
  perform test.as_user(who);
  return public.shared_rack_respond_invitation(inv, true) ->> 'outcome';
end $$;
grant execute on all functions in schema test to public;

do $$
declare
  h uuid[] := '{}'; cp uuid; cw uuid; v uuid; r uuid; b1 uuid; b2 uuid; c1 uuid; d1 uuid;
  pl1 uuid; pl2 uuid; plc uuid; pld uuid; inv uuid; q uuid; q2 uuid; j jsonb; n bigint; m bigint; t text;
begin
  perform test.mk_users(6);
  for i in 1..5 loop
    perform test.as_user(i);
    h := h || public.create_household('Home ' || i);
    update public.profiles set display_name = (array['Ann', 'Bob', 'Cy', 'Dee', 'Eve'])[i] where id = auth.uid();
  end loop;
  perform test.su();
  update public.profiles set handle = 'dee_cellar' where id = test.uid(4);
  perform test.as_service();
  insert into public.producers (name, status, origin) values ('Hold Estate', 'canonical', 'verified') returning id into cp;
  insert into public.wines (producer_id, name, wine_type, status, origin)
    values (cp, 'Held Red', 'red', 'canonical', 'verified') returning id into cw;
  insert into public.wine_vintages (wine_id, year) values (cw, 2017) returning id into v;
  perform test.su();
  insert into public.bottles (household_id, vintage_id) values (h[2], v) returning id into b1;
  insert into public.bottles (household_id, vintage_id) values (h[2], v) returning id into b2;
  insert into public.bottles (household_id, vintage_id) values (h[3], v) returning id into c1;
  insert into public.bottles (household_id, vintage_id) values (h[4], v) returning id into d1;

  perform test.as_user(1);
  r := (public.shared_rack_create('Cellar door', 'rack', 'rack_classic', 'depth', 4::smallint, 6::smallint, 1::smallint, null) ->> 'rack_id')::uuid;
  perform test.rec('setup: Bob, Cy and Dee join Ann''s rack',
    test.hd_join(r, 2) = 'accepted' and test.hd_join(r, 3) = 'accepted' and test.hd_join(r, 4) = 'accepted');
  perform test.as_user(1);
  perform public.shared_rack_set_member_role(r, test.uid(2), 'owner');

  -- ================================================================================================
  -- 1. A departure clears what could point back at the person (B-2)
  -- ================================================================================================
  perform test.as_user(2);
  pl1 := test.hd_place(r, b1, 1, 1);
  pl2 := test.hd_place(r, b2, 1, 2);
  perform public.shared_rack_move(r, pl1, 1::smallint, 1::smallint, 1::smallint, 2::smallint, 1::smallint, 1::smallint);
  inv := (public.shared_rack_invite(r, test.uid(5)) ->> 'invitation_id')::uuid;
  perform test.as_user(5); perform public.shared_rack_respond_invitation(inv, false);
  perform test.as_user(2);
  perform public.shared_rack_take_out(r, pl2, 1::smallint, 2::smallint, 1::smallint);
  perform test.su();
  perform test.rec('setup: Bob''s writes are counted in private.rate_events',
    test.hd_count(format($q$select 1 from private.rate_events where user_id = %L and bucket like 'shared\_rack\_%%'$q$, test.uid(2))) > 0);
  perform test.as_user(2);
  j := public.my_shared_rack_export();
  perform test.rec('before leaving, Bob''s export has the invitation he sent (without the person he sent it to) and the one he accepted',
    exists (select 1 from jsonb_array_elements(j -> 'invitations') i where i ->> 'direction' = 'sent' and i ->> 'status' = 'declined')
    and exists (select 1 from jsonb_array_elements(j -> 'invitations') i where i ->> 'direction' = 'received' and i ->> 'status' = 'accepted')
    and position(test.uid(5)::text in (j -> 'invitations')::text) = 0 and (j -> 'invitations')::text !~ 'Eve');
  perform test.rec('Bob leaves', public.shared_rack_leave(r) ->> 'outcome' = 'left');
  perform test.su();
  perform test.rec('no line of the rack names Bob, and no line keeps the id of a bottle of his',
    test.hd_count(format('select 1 from private.shared_rack_events where rack_id = %L and %L in (actor_id, owner_id, subject_id)', r, test.uid(2))) = 0
    and test.hd_count(format('select 1 from private.shared_rack_events where bottle_id in (%L, %L)', b1, b2)) = 0);
  perform test.rec('the lines of his finished stay (the bottle he took out) no longer share its placement',
    test.hd_count(format('select 1 from private.shared_rack_events where placement_id = %L', pl2)) = 0);
  perform test.rec('...while his bottle that stands keeps its lines tied to it, and its owner (operational: ADR-010 §15)',
    test.hd_count(format('select 1 from private.shared_rack_events where placement_id = %L', pl1)) = 2
    and test.hd_count(format('select 1 from private.shared_rack_placements where id = %L and owner_user_id = %L and placed_by is null', pl1, test.uid(2))) = 1);
  perform test.rec('his ended membership keeps only its days, not who ended it or who invited him',
    test.hd_count(format($q$select 1 from private.shared_rack_members where rack_id = %L and user_id = %L and status = 'left'
      and joined_at = date_trunc('day', joined_at, 'UTC') and ended_at = date_trunc('day', ended_at, 'UTC')
      and ended_by is null and invited_by is null$q$, r, test.uid(2))) = 1);
  perform test.rec('the invitation he accepted is deleted',
    test.hd_count(format($q$select 1 from private.shared_rack_invitations where rack_id = %L and invited_user_id = %L$q$, r, test.uid(2))) = 0);
  perform test.rec('the counts of what he did in shared racks are deleted (their moments would match the lines)',
    test.hd_count(format($q$select 1 from private.rate_events where user_id = %L and bucket like 'shared\_rack\_%%'$q$, test.uid(2))) = 0);
  perform test.rec('Eve''s no keeps its inviter for its week of quiet...',
    test.hd_count(format($q$select 1 from private.shared_rack_invitations where id = %L and invited_by = %L$q$, inv, test.uid(2))) = 1);
  perform test.as_user(1);
  perform test.rec('...but the owners'' list does not name an inviter who left (M-3)',
    (select invited_by_name is null and invited_name = 'Eve' from public.shared_rack_invitations(r) where id = inv));
  perform test.rec('Ann still follows Bob''s standing bottle by its placement, and is not told it was his',
    test.count_of(format('select 1 from public.shared_rack_events(%L, p_placement => %L)', r, pl1)) = 2
    and test.count_of(format('select 1 from public.shared_rack_events(%L, p_placement => %L) where owner_id is not null or bottle_id is not null', r, pl1)) = 0);
  perform test.su();
  set local session_replication_role = replica;
  update private.shared_rack_invitations set responded_at = responded_at - interval '8 days' where id = inv;
  set local session_replication_role = origin;
  perform private.shared_rack_retention();
  perform test.rec('after the week of quiet the hourly sweep clears the decline''s inviter',
    test.hd_count(format('select 1 from private.shared_rack_invitations where id = %L and invited_by is null', inv)) = 1);

  -- ================================================================================================
  -- 2. The legal hold: an access request is not frustrated by leaving or by the retention (B-1)
  -- ================================================================================================
  perform test.as_user(3); plc := test.hd_place(r, c1, 3, 3);
  perform test.su();
  q := private.shared_rack_request_open(test.uid(3), 'access');
  n := test.hd_count(format('select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id)', test.uid(3)));
  insert into private.rate_events (user_id, bucket, at) values (test.uid(3), 'shared_rack_write', now() - interval '2 days');
  perform test.as_user(3);
  perform test.rec('Cy, with an access request open, leaves', public.shared_rack_leave(r) ->> 'outcome' = 'left');
  perform test.su();
  perform test.rec('...her counts of writes go at once all the same: no export has them, so no hold keeps them (ADR-010 §15.2)',
    test.hd_count(format($q$select 1 from private.rate_events where user_id = %L and bucket like 'shared\_rack\_%%'$q$, test.uid(3))) = 0);
  perform test.rec('...her lines still name her (the answer covers them), and the line that says someone left does not',
    test.hd_count(format('select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id)', test.uid(3))) = n
    and test.hd_count(format($q$select 1 from private.shared_rack_events where rack_id = %L and event_type = 'member_left'
      and seq = (select max(seq) from private.shared_rack_events where rack_id = %L) and actor_id is null and subject_id is null$q$, r, r)) = 1);
  perform test.rec('...her ended membership says only the day it ended',
    test.hd_count(format($q$select 1 from private.shared_rack_members where rack_id = %L and user_id = %L and ended_at = date_trunc('day', ended_at, 'UTC')$q$, r, test.uid(3))) = 1);
  set local session_replication_role = replica;
  update private.shared_rack_members set ended_at = ended_at - interval '13 months' where user_id = test.uid(3);
  set local session_replication_role = origin;
  j := private.shared_rack_retention();
  perform test.rec('the retention under the hold: her membership row and her lines stay',
    test.hd_count(format('select 1 from private.shared_rack_members where user_id = %L', test.uid(3))) = 1
    and test.hd_count(format('select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id)', test.uid(3))) = n);
  perform test.rec('the operator''s view does not count a held departure as overdue',
    (public.admin_shared_racks_privacy() -> 'overdue' ->> 'departures')::int = 0);
  perform test.decide(q, true);
  perform test.as_user(3);
  perform test.rec('granted: her OWN export is the answer, with every line the hold kept (all of it, page by page)',
    jsonb_array_length(test.my_history()) = n and jsonb_array_length(test.my_history(1)) = n);
  perform test.su();
  j := test.close(q);
  perform test.rec('closing the request applies what was held, in the same transaction',
    j ->> 'outcome' = 'closed'
    and test.hd_count(format('select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id)', test.uid(3))) = 0
    and test.hd_count(format('select 1 from private.shared_rack_events where bottle_id = %L', c1)) = 0
    and test.hd_count(format($q$select 1 from private.shared_rack_members where user_id = %L and joined_at = date_trunc('day', joined_at, 'UTC')$q$, test.uid(3))) = 1);
  perform test.as_user(3);
  perform test.rec('...and her export no longer has those lines (she left the rack; the hold kept them only while it ran)',
    test.my_history() = '[]'::jsonb);
  perform test.su();
  j := private.shared_rack_retention();
  perform test.rec('the next retention deletes her old membership and the counts older than 24 hours',
    test.hd_count(format('select 1 from private.shared_rack_members where user_id = %L', test.uid(3))) = 0
    and test.hd_count(format($q$select 1 from private.rate_events where user_id = %L and bucket like 'shared\_rack\_%%'$q$, test.uid(3))) = 0);
  perform test.rec('a second run finds nothing more to do',
    (private.shared_rack_retention() - 'racks_settled') = '{"invitations":0,"memberships":0,"history_lines":0,"racks":0,"requests":0,"requests_closed":0}'::jsonb);

  -- the hourly sweep heals what a departure left (here: a line put back by hand, past the guard)
  set local session_replication_role = replica;
  update private.shared_rack_events set actor_id = test.uid(2), actor_name = 'Bob'
   where seq = (select min(seq) from private.shared_rack_events where rack_id = r and actor_id is null);
  set local session_replication_role = origin;
  perform test.rec('the hourly sweep clears a former member found in a line again',
    (private.shared_rack_retention() ->> 'history_lines')::int >= 1
    and test.hd_count(format('select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id)', test.uid(2))) = 0);

  -- refusing an access request ends its hold like closing does, in the same transaction
  set local session_replication_role = replica;
  update private.shared_rack_events set actor_id = test.uid(2), actor_name = 'Bob'
   where seq = (select min(seq) from private.shared_rack_events where rack_id = r and actor_id is null);
  set local session_replication_role = origin;
  q := private.shared_rack_request_open(test.uid(2), 'access');
  perform private.shared_rack_retention();
  perform test.rec('a former member under a hold stays in the line the sweep would have cleared',
    test.hd_count(format('select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id)', test.uid(2))) = 1);
  j := test.decide(q, false);
  perform test.rec('refusing the request applies what was held at once',
    j ->> 'outcome' = 'refused'
    and test.hd_count(format('select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id)', test.uid(2))) = 0);

  -- a counted write of someone else's feature is not touched by the shared racks' pruning
  insert into private.rate_events (user_id, bucket, at) values (test.uid(1), 'other_feature', now() - interval '3 days'),
                                                              (test.uid(1), 'shared_rack_write', now() - interval '3 days');
  perform private.shared_rack_retention();
  perform test.rec('the retention prunes the shared racks'' counts older than 24 hours, and no other feature''s',
    test.hd_count(format($q$select 1 from private.rate_events where user_id = %L and bucket = 'other_feature'$q$, test.uid(1))) = 1
    and test.hd_count(format($q$select 1 from private.rate_events where user_id = %L and bucket = 'shared_rack_write' and at < now() - interval '24 hours'$q$, test.uid(1))) = 0);

  -- ================================================================================================
  -- 3. The register keeps its own rules, for every role (M-4, m-1)
  -- ================================================================================================
  perform test.rec('a row cannot be typed in as granted, nor with a cutoff',
    test.error_of(format($q$insert into private.shared_rack_privacy_requests (user_id, kind, status, due_at, decided_at) values (%L, 'erasure', 'granted', now(), now())$q$, test.uid(4))) like 'P0001:%'
    and test.error_of(format($q$insert into private.shared_rack_privacy_requests (user_id, kind, due_at, cutoff) values (%L, 'erasure', now(), 'infinity')$q$, test.uid(4))) like 'P0001:%');
  insert into private.shared_rack_privacy_requests (user_id, kind, received_at, due_at)
    values (test.uid(4), 'erasure', now() - interval '3 days', now() + interval '10 years') returning id into q;
  perform test.rec('a typed due date is replaced by a month after receipt',
    test.hd_val(format($q$select (due_at = received_at + interval '1 month')::text from private.shared_rack_privacy_requests where id = %L$q$, q)) = 'true');
  perform test.rec('due_at never moves; open -> closed is no step; a cutoff is never typed; an open row is never deleted; no truncate',
    test.error_of(format('update private.shared_rack_privacy_requests set due_at = due_at + interval ''1 day'' where id = %L', q)) like 'P0001:%'
    and test.error_of(format('update private.shared_rack_privacy_requests set status = ''closed'', closed_at = now() where id = %L', q)) like 'P0001:%'
    and test.error_of(format('update private.shared_rack_privacy_requests set cutoff = now() where id = %L', q)) like 'P0001:%'
    and test.error_of(format('delete from private.shared_rack_privacy_requests where id = %L', q)) like 'P0001:%'
    and test.error_of('truncate private.shared_rack_privacy_requests') like 'P0001:%');
  perform test.rec('an extension: once, while open, by one or two months, for a reason from the list',
    test.error_of(format('update private.shared_rack_privacy_requests set extended_to = due_at + interval ''3 months'', extension_reason = ''complexity'' where id = %L', q)) like 'P0001:%'
    and private.shared_rack_request_extend(q, 'because', 1) ->> 'outcome' = 'invalid'
    and private.shared_rack_request_extend(q, 'complexity', 3) ->> 'outcome' = 'invalid'
    and private.shared_rack_request_extend(q, 'complexity', 2) ->> 'outcome' = 'extended'
    and private.shared_rack_request_extend(q, 'complexity', 1) ->> 'outcome' = 'already_extended'
    and test.hd_val(format($q$select (extended_to = due_at + interval '2 months')::text from private.shared_rack_privacy_requests where id = %L$q$, q)) = 'true');
  perform test.rec('forget_person does nothing for a request that is not a granted erasure or objection (m-1)',
    private.shared_rack_forget_person(q) ->> 'outcome' = 'not_applicable');
  perform test.decide(q, true);
  t := test.hd_val(format('select cutoff::text from private.shared_rack_privacy_requests where id = %L', q));
  perform test.rec('...and sets the cutoff once: a second call changes nothing',
    t is not null and private.shared_rack_forget_person(q) ->> 'outcome' = 'not_applicable'
    and test.hd_val(format('select cutoff::text from private.shared_rack_privacy_requests where id = %L', q)) = t);
  perform test.close(q);

  -- ================================================================================================
  -- 4. The admin portal's wrappers (M-4): service role only, the admin's id recorded, never the person's data
  -- ================================================================================================
  perform test.as_user(4);
  perform test.rec('a signed-in person cannot call the admin wrappers',
    test.denied(format('select public.admin_shared_rack_requests(%L, ''dee_cellar'')', test.uid(4))));
  perform test.as_service();
  perform test.rec('without an admin account nothing is done',
    public.admin_shared_rack_requests(null, 'dee_cellar') ->> 'outcome' = 'forbidden'
    and public.admin_shared_rack_request_open(gen_random_uuid(), 'dee_cellar', 'restriction') ->> 'outcome' = 'forbidden');
  perform test.rec('an unknown person is not found; a known one by handle (with or without @) or account id',
    public.admin_shared_rack_requests(test.uid(6), 'nobody_here') ->> 'outcome' = 'not_found'
    and public.admin_shared_rack_requests(test.uid(6), '@Dee_Cellar') ->> 'outcome' = 'found'
    and public.admin_shared_rack_requests(test.uid(6), test.uid(4)::text) ->> 'outcome' = 'found');
  j := public.admin_shared_rack_request_open(test.uid(6), 'dee_cellar', 'restriction');
  q2 := (j ->> 'id')::uuid;
  perform test.rec('a request is opened for all of the person''s racks', j ->> 'outcome' = 'opened'
    and public.admin_shared_rack_request_open(test.uid(6), 'dee_cellar', 'restriction', now() + interval '1 day') ->> 'outcome' = 'invalid'
    and public.admin_shared_rack_request_open(test.uid(6), 'dee_cellar', 'gossip') ->> 'outcome' = 'invalid');
  j := public.admin_shared_rack_requests(test.uid(6), 'dee_cellar');
  perform test.rec('the admin sees that person''s unfinished requests: kind, scope, state and dates, no id of the person and no data',
    jsonb_array_length(j -> 'requests') = 1 and j -> 'requests' -> 0 ->> 'kind' = 'restriction'
    and j -> 'requests' -> 0 ->> 'scope' = 'all' and (j -> 'requests' -> 0 ->> 'identityVerified')::boolean = false
    and position(test.uid(4)::text in j::text) = 0 and position(r::text in j::text) = 0 and j::text !~* '("dee"|dee_cellar|cellar door)');
  t := concat_ws(',', public.admin_shared_rack_request_decide(test.uid(6), q2, true) ->> 'outcome',
                 public.admin_shared_rack_request_verify(test.uid(6), q2) ->> 'outcome',
                 public.admin_shared_rack_request_verify(test.uid(6), q2) ->> 'outcome',
                 public.admin_shared_rack_request_extend(test.uid(6), q2, 'number_of_requests', 1) ->> 'outcome');
  perform test.rec('granting needs the identity verified first (verified once; extended once): ' || t,
    t = 'not_verified,verified,already_verified,extended');
  perform test.as_user(4); pld := test.hd_place(r, d1, 4, 4);
  perform test.as_service();
  perform test.rec('...then it is granted, by whom is recorded',
    public.admin_shared_rack_request_decide(test.uid(6), q2, true) = '{"outcome": "granted"}'::jsonb);
  perform test.su();
  perform test.rec('...decided_by is the admin, decided_at from the clock',
    test.hd_count(format('select 1 from private.shared_rack_privacy_requests where id = %L and decided_by = %L and decided_at = now()', q2, test.uid(6))) = 1);
  -- M-1: the restricted person's lines are masked, and say when only to the minute
  perform test.as_user(1);
  perform test.rec('restriction: Ann reads Dee''s lines without her, to the minute',
    test.count_of(format('select 1 from public.shared_rack_events(%L, p_limit => 100) where %L in (actor_id, owner_id, subject_id)', r, test.uid(4))) = 0
    and test.count_of(format($q$select 1 from public.shared_rack_events(%L, p_placement => %L) where occurred_at <> date_trunc('minute', occurred_at, 'UTC')$q$, r, pld)) = 0
    and test.count_of(format('select 1 from public.shared_rack_events(%L, p_placement => %L)', r, pld)) = 1);
  perform test.as_user(4);
  perform test.rec('...Dee herself reads her own lines as they are',
    test.count_of(format('select 1 from public.shared_rack_events(%L, p_placement => %L) where actor_id = %L', r, pld, test.uid(4))) = 1);
  perform test.as_service();
  j := public.admin_shared_rack_request_close(test.uid(6), q2);
  perform test.rec('closing it is recorded too, and the request leaves the admin''s list',
    j ->> 'outcome' = 'closed'
    and jsonb_array_length(public.admin_shared_rack_requests(test.uid(6), 'dee_cellar') -> 'requests') = 0);
  q2 := (public.admin_shared_rack_request_open(test.uid(6), 'dee_cellar', 'access') ->> 'id')::uuid;
  perform public.admin_shared_rack_request_verify(test.uid(6), q2);
  j := public.admin_shared_rack_request_decide(test.uid(6), q2, true);
  perform test.rec('an access request granted through the portal answers the outcome only: the export is the person''s own',
    j = '{"outcome": "granted"}'::jsonb);
  j := public.admin_shared_rack_request_close(test.uid(6), q2);
  perform test.rec('...and is closed', j = '{"outcome": "closed"}'::jsonb);
  perform test.su();
  perform test.rec('...closed_by is the admin',
    test.hd_count(format('select 1 from private.shared_rack_privacy_requests where id = %L and closed_by = %L', q2, test.uid(6))) = 1);

  -- ================================================================================================
  -- 5. An operator's removal reads as an ordinary departure (m-5)
  -- ================================================================================================
  perform test.as_service();
  perform test.rec('the operator removes Dee through the portal: counts only',
    public.admin_shared_rack_remove_person(test.uid(6), 'dee_cellar') = '{"outcome": "removed", "racksLeft": 1, "racksArchived": 0}'::jsonb);
  perform test.su();
  perform test.rec('...the members read "a former member left", as any leave, and no line names her',
    test.hd_count(format($q$select 1 from private.shared_rack_events where rack_id = %L and event_type = 'member_left'
       and seq = (select max(seq) from private.shared_rack_events where rack_id = %L) and actor_id is null and subject_id is null and detail is null$q$, r, r)) = 1
    and test.hd_count(format('select 1 from private.shared_rack_events where %L in (actor_id, owner_id, subject_id)', test.uid(4))) = 0);
  perform test.rec('...her standing bottle stays hers (operational)',
    test.hd_count(format('select 1 from private.shared_rack_placements where id = %L and owner_user_id = %L', pld, test.uid(4))) = 1);

  -- ================================================================================================
  -- 6. An account's deletion takes its requests along: the person's own erasure of everything
  -- ================================================================================================
  q := private.shared_rack_request_open(test.uid(5), 'access');
  delete from auth.users where id = test.uid(5);
  perform test.rec('the account''s deletion deletes its requests (the guard lets that one through)',
    test.hd_count(format('select 1 from private.shared_rack_privacy_requests where id = %L', q)) = 0);
  perform test.rec('the operator''s view: nothing overdue',
    (select bool_and(value::text = '0') from jsonb_each(public.admin_shared_racks_privacy() -> 'overdue')));
end $$;
rollback;
