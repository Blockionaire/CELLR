-- Migration 0086: blocking, reports, and the filter for names and notes others see. A block and a request at the same
-- moment: scripts/db-block-concurrency.sh.
begin;
\ir _api_caller.sql

-- What the private tables hold, for the checks made in a session's or the service role's place.
create function test.ss_blocks(a int, b int) returns bigint language sql security definer as $$
  select count(*) from private.user_blocks where blocker_id = test.uid(a) and blocked_id = test.uid(b)
$$;
create function test.ss_between(a int, b int) returns bigint language sql security definer as $$
  select (select count(*) from public.friendships where test.uid(a) in (requester, addressee) and test.uid(b) in (requester, addressee))
       + (select count(*) from public.wine_recommendations where test.uid(a) in (sender, recipient) and test.uid(b) in (sender, recipient))
       + (select count(*) from public.sharing_picks where test.uid(a) in (owner, friend) and test.uid(b) in (owner, friend))
$$;
create function test.ss_reports(r int) returns bigint language sql security definer as $$
  select count(*) from private.content_reports where reporter_id = test.uid(r)
$$;
create function test.ss_report(p_ref uuid) returns private.content_reports language sql security definer as $$
  select * from private.content_reports where ref_id = p_ref order by created_at desc limit 1
$$;
create function test.ss_sent(a int, b int) returns bigint language sql security definer as $$
  select count(*) from public.wine_recommendations where sender = test.uid(a) and recipient = test.uid(b)
$$;
create function test.ss_befriend(a int, b int) returns void language sql security definer as $$
  insert into public.friendships (requester, addressee, status, accepted_at) values (test.uid(a), test.uid(b), 'accepted', now())
$$;
grant execute on all functions in schema test to public;

do $$
declare
  h1 uuid; h2 uuid; k uuid := gen_random_uuid(); pr uuid; w uuid; v uuid; t1 uuid; t2 uuid; t3 uuid; rec uuid; rec2 uuid; rv uuid; rv2 uuid;
  j jsonb; r record; c private.content_reports; fid uuid;
begin
  perform test.mk_users(9);
  update public.profiles set handle = 'anna', display_name = 'Anna' where id = test.uid(1);
  update public.profiles set handle = 'bram', display_name = 'Bram' where id = test.uid(2);
  update public.profiles set handle = 'cleo', display_name = 'Cleo' where id = test.uid(3);
  perform test.as_user(1); h1 := public.create_household('Een');
  perform test.as_user(2); h2 := public.create_household('Twee');
  perform test.su();
  -- 4 lives with 1
  insert into public.household_members (household_id, user_id, role) values (h1, test.uid(4), 'member');
  insert into public.producers (name, country_code, status, origin) values ('Domaine Veilig', 'FR', 'canonical', 'verified') returning id into pr;
  insert into public.wines (producer_id, name, wine_type, country_code, status, origin)
    values (pr, 'Cuvée Rust', 'red', 'FR', 'canonical', 'verified') returning id into w;
  insert into public.wine_vintages (wine_id, year) values (w, 2019) returning id into v;

  -- ---- who may call -----------------------------------------------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('a signed-in person cannot block directly', test.denied(format('select public.block_person(%L, %L)', test.uid(1), test.uid(2))));
  perform test.rec('...nor unblock', test.denied(format('select public.unblock_person(%L, %L)', test.uid(1), test.uid(2))));
  perform test.rec('...nor list blocks, their own or another''s', test.denied(format('select * from public.blocked_people(%L)', test.uid(1))));
  perform test.rec('...nor report directly', test.denied(format('select public.submit_content_report(%L, ''person'', %L, ''spam'')', test.uid(1), test.uid(2))));
  perform test.rec('...nor read, handle or purge reports', test.denied('select public.admin_content_reports(''new'', 10, 0)')
    and test.denied(format('select public.admin_set_content_report(%L, ''handled'', %L)', test.uid(1), test.uid(1)))
    and test.denied('select public.content_reports_purge()'));
  perform test.rec('...nor send a recommendation as someone', test.denied(format('select public.recommend_wine_once(%L, %L, %L, null, %L)', test.uid(1), test.uid(2), v, k)));
  perform test.rec('...nor read or write a table of these', test.denied('select 1 from private.user_blocks')
    and test.denied('select 1 from private.content_reports') and test.denied('select 1 from private.recommendation_sends')
    and test.denied(format('insert into private.user_blocks (blocker_id, blocked_id) values (%L, %L)', test.uid(1), test.uid(2))));
  perform test.rec('...nor ask whether two people block each other', test.denied(format('select private.is_blocked(%L, %L)', test.uid(1), test.uid(2))));
  perform test.as_anon();
  perform test.rec('nor can a visitor', test.denied(format('select public.block_person(%L, %L)', test.uid(1), test.uid(2)))
    and test.denied(format('select public.submit_content_report(%L, ''person'', %L, ''spam'')', test.uid(1), test.uid(2))));
  perform test.as_service();
  perform test.rec('the service role reaches the tables only through the functions',
    test.denied('select 1 from private.user_blocks') and test.denied('select 1 from private.content_reports')
    and test.denied('select 1 from private.recommendation_sends'));
  perform test.su();
  perform test.rec('row-level security is on for all three tables',
    (select bool_and(relrowsecurity) from pg_class where oid in ('private.user_blocks'::regclass, 'private.content_reports'::regclass, 'private.recommendation_sends'::regclass)));

  -- ---- blocking ends everything between two people -----------------------------------------------------------------
  perform test.ss_befriend(1, 2);
  insert into public.sharing_picks (owner, friend, item) values (test.uid(1), test.uid(2), 'cellar'), (test.uid(2), test.uid(1), 'taste');
  perform test.as_user(1); rec := public.recommend_wine(test.uid(2), v, 'Lekker bij lam');
  perform test.as_user(2); rec2 := public.recommend_wine(test.uid(1), v, 'Probeer deze');
  perform test.ss_befriend(1, 3);
  perform test.as_service();
  perform test.rec('blocking answers blocked', public.block_person(test.uid(1), test.uid(2)) = 'blocked');
  perform test.rec('...the friendship, picks and recommendations between them are gone, both ways', test.ss_between(1, 2) = 0);
  perform test.rec('...nobody else''s are', test.ss_between(1, 3) = 1);
  perform test.rec('...again: the same answer, one row', public.block_person(test.uid(1), test.uid(2)) = 'blocked' and test.ss_blocks(1, 2) = 1);
  perform test.as_api_caller(1);
  perform test.rec('the blocker does not find them, by account name', test.count_of('select * from public.find_person(''@bram'')') = 0);
  perform test.as_api_caller(2);
  perform test.rec('the blocked person does not find the blocker either', test.count_of('select * from public.find_person(''@anna'')') = 0);
  perform test.rec('...but still finds others', test.count_of('select * from public.find_person(''@cleo'')') = 1);
  perform test.rec('...a request gets the answer for an account that does not exist',
    public.send_friend_request(test.uid(1)) = 'not_found' and public.send_friend_request(test.uid(99)) = 'not_found');
  perform test.as_api_caller(1);
  perform test.rec('...the blocker''s request too', public.send_friend_request(test.uid(2)) = 'not_found' and test.ss_between(1, 2) = 0);
  perform test.rec('...and nothing they share is visible: ratings, access, recommendations',
    test.count_of(format('select * from public.friend_ratings(%L)', test.uid(2))) = 0
    and test.count_of('select * from public.my_recommendations()') = 0
    and test.denied(format('select public.recommend_wine(%L, %L)', test.uid(2), v)));
  perform test.su();
  perform test.rec('no friendship or recommendation row between them can be written, whoever writes it',
    test.error_of(format('insert into public.friendships (requester, addressee) values (%L, %L)', test.uid(2), test.uid(1))) = 'P0001:not_found'
    and test.error_of(format('insert into public.wine_recommendations (sender, recipient, producer, wine, wine_type) values (%L, %L, ''a'', ''b'', ''red'')', test.uid(2), test.uid(1))) = 'P0001:not_found');

  perform test.rec('...a choice of what to share with them is left out, whoever writes it; the rest is saved',
    test.affected(format('insert into public.sharing_picks (owner, friend, item) values (%1$L, %2$L, ''cellar''), (%1$L, %3$L, ''cellar'')', test.uid(1), test.uid(2), test.uid(3))) = 1
    and test.ss_between(1, 2) = 0 and test.ss_between(1, 3) = 2);

  -- an open request ends too, and an answer to it afterwards finds nothing
  perform test.as_api_caller(5);
  perform test.rec('a request before the block is sent', public.send_friend_request(test.uid(6)) = 'sent');
  perform test.su();
  select id into fid from public.friendships where requester = test.uid(5);
  perform test.as_service();
  perform public.block_person(test.uid(6), test.uid(5));
  perform test.as_user(6);
  perform test.rec('an open request ends with the block: accepting it finds nothing', not public.respond_friend_request(fid, true)
    and test.ss_between(5, 6) = 0);

  -- ---- the list, and what the blocked person can find out ----------------------------------------------------------
  perform test.as_service();
  select * into r from public.blocked_people(test.uid(1));
  perform test.rec('my list names whom I block', r.user_id = test.uid(2) and r.handle = 'bram' and r.display_name = 'Bram');
  perform test.rec('...and never tells the blocked person', test.count_of(format('select * from public.blocked_people(%L)', test.uid(2))) = 0);
  perform test.su();
  update private.user_blocks set created_at = now() - interval '2 minutes' where blocker_id = test.uid(1);
  perform test.as_service();
  perform test.rec('blocking someone who blocks you answers as for an unknown account, and keeps nothing',
    public.block_person(test.uid(2), test.uid(1)) = 'not_found' and public.block_person(test.uid(2), test.uid(99)) = 'not_found'
    and test.ss_blocks(2, 1) = 0);
  perform test.rec('...unblocking them does nothing', not public.unblock_person(test.uid(2), test.uid(1)) and test.ss_blocks(1, 2) = 1);
  perform test.rec('you cannot block yourself', public.block_person(test.uid(1), test.uid(1)) = 'not_found');
  perform test.rec('...nor act for nobody', test.denied(format('select public.block_person(null, %L)', test.uid(1))));

  perform test.rec('two people who block each other within a minute: both blocks stand, and each sees their own',
    public.block_person(test.uid(8), test.uid(9)) = 'blocked' and public.block_person(test.uid(9), test.uid(8)) = 'blocked'
    and test.ss_blocks(8, 9) = 1 and test.ss_blocks(9, 8) = 1
    and test.count_of(format('select * from public.blocked_people(%L)', test.uid(9))) = 1);
  perform test.rec('...and one of them lifting theirs leaves the other''s', public.unblock_person(test.uid(9), test.uid(8)) and test.ss_blocks(8, 9) = 1);

  -- ---- one household ------------------------------------------------------------------------------------------------
  perform test.as_user(1);
  insert into public.tastings (household_id, vintage_id, score, note) values (h1, v, 8, 'Mooi rond') returning id into t1;
  perform test.as_service();
  perform test.rec('people of one household can block each other, both ways',
    public.block_person(test.uid(1), test.uid(4)) = 'blocked' and public.block_person(test.uid(4), test.uid(1)) = 'blocked');
  perform test.as_user(4);
  perform test.rec('...and the shared cellar and its notes stay shared', test.count_of(format('select 1 from public.tastings where id = %L', t1)) = 1
    and test.count_of(format('select 1 from public.households where id = %L', h1)) = 1
    and test.count_of(format('select 1 from public.household_members where household_id = %L', h1)) = 2);

  -- ---- unblocking ---------------------------------------------------------------------------------------------------
  perform test.as_service();
  perform test.rec('unblocking says there was a block', public.unblock_person(test.uid(1), test.uid(2)));
  perform test.rec('...once', not public.unblock_person(test.uid(1), test.uid(2)));
  perform test.rec('...and brings nothing back', test.ss_between(1, 2) = 0);
  perform test.as_api_caller(2);
  perform test.rec('...but they can find and ask each other again', test.count_of('select * from public.find_person(''@anna'')') = 1
    and public.send_friend_request(test.uid(1)) = 'sent');

  -- ---- reports --------------------------------------------------------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('(accepting again)', public.respond_friend_request((select id from public.friendships where requester = test.uid(2) and addressee = test.uid(1)), true));
  perform test.as_user(2);
  rec := public.recommend_wine(test.uid(1), v, 'Iets naars');
  insert into public.tastings (household_id, vintage_id, score, note) values (h2, v, 3, 'Een nare notitie') returning id into t2;
  insert into public.tastings (household_id, vintage_id, score) values (h2, v, 3) returning id into t3;
  perform test.as_service();
  perform test.rec('a recommendation sent to me can be reported', public.submit_content_report(test.uid(1), 'recommendation', rec, 'offensive', '  Dit is niet leuk ') = 'received');
  c := test.ss_report(rec);
  perform test.rec('...with a copy of what I saw, who sent it, and my words tidied',
    c.subject_id = test.uid(2) and c.reporter_id = test.uid(1) and c.status = 'new' and c.detail = 'Dit is niet leuk'
    and c.content ->> 'text' = 'Iets naars' and c.content ->> 'producer' = 'Domaine Veilig' and c.content ->> 'displayName' = 'Bram' and c.content ->> 'handle' = 'bram');
  perform test.rec('...again while it is open: the same answer, one report',
    public.submit_content_report(test.uid(1), 'recommendation', rec, 'spam') = 'received' and test.ss_reports(1) = 1);
  perform test.rec('someone else''s recommendation cannot be reported, nor one''s own',
    public.submit_content_report(test.uid(3), 'recommendation', rec, 'spam') = 'not_found'
    and public.submit_content_report(test.uid(2), 'recommendation', rec, 'spam') = 'not_found');
  perform test.rec('a friend''s shared note can be reported', public.submit_content_report(test.uid(1), 'note', t2, 'harassment') = 'received'
    and (test.ss_report(t2)).content ->> 'text' = 'Een nare notitie');
  perform test.rec('...not a tasting without a note, one''s own, or a stranger''s',
    public.submit_content_report(test.uid(1), 'note', t3, 'spam') = 'not_found'
    and public.submit_content_report(test.uid(2), 'note', t2, 'spam') = 'not_found'
    and public.submit_content_report(test.uid(3), 'note', t2, 'spam') = 'not_found');
  perform test.rec('...but a member of its household can report one, blocked or not', public.submit_content_report(test.uid(4), 'note', t1, 'other') = 'received');
  perform test.rec('a person can be reported, also one who blocks you', public.submit_content_report(test.uid(5), 'person', test.uid(6), 'impersonation') = 'received'
    and test.ss_reports(5) = 1);
  perform test.rec('...an unknown account gets the same answer, twice, and nothing is kept',
    public.submit_content_report(test.uid(5), 'person', test.uid(99), 'spam') = 'received'
    and public.submit_content_report(test.uid(5), 'person', test.uid(99), 'spam') = 'received' and test.ss_reports(5) = 1);
  perform test.rec('...never oneself', public.submit_content_report(test.uid(5), 'person', test.uid(5), 'spam') = 'not_found');
  perform test.rec('an unknown kind or reason is refused',
    test.error_of(format('select public.submit_content_report(%L, ''photo'', %L, ''spam'')', test.uid(1), test.uid(2))) like '22023:%'
    and test.error_of(format('select public.submit_content_report(%L, ''person'', %L, ''boring'')', test.uid(1), test.uid(2))) like '22023:%');

  -- the copy survives a block, which deletes the recommendation itself
  perform public.block_person(test.uid(1), test.uid(2));
  perform test.rec('the copy stays when the recommendation goes', test.ss_between(1, 2) = 0 and (test.ss_report(rec)).content ->> 'text' = 'Iets naars');
  perform public.unblock_person(test.uid(1), test.uid(2));

  -- ---- published reviews --------------------------------------------------------------------------------------------
  perform test.su();
  insert into public.community_reviews (tasting_id, user_id, subject_wine_id, vintage_year, score, body, tasted_on)
    values (t2, test.uid(2), w, 2019, 3, 'Een gemene recensie', '2026-12-01') returning id into rv;
  perform test.as_service();
  perform test.rec('while the community is closed there is no review to report', public.submit_content_report(test.uid(1), 'review', rv, 'offensive') = 'not_found');
  perform public.admin_community_open(true, 'tests of reports', 'test suite');
  perform test.rec('a published review can be reported', public.submit_content_report(test.uid(1), 'review', rv, 'harassment', 'zie tekst') = 'received'
    and (test.ss_report(rv)).content ->> 'text' = 'Een gemene recensie');
  perform test.su();
  perform test.rec('...and counts for the community''s own queue', (select reason = 'offensive' and detail = 'zie tekst' from public.community_review_reports where review_id = rv and reporter_id = test.uid(1)));
  perform test.rec('...not one''s own', public.submit_content_report(test.uid(2), 'review', rv, 'spam') = 'not_found');
  perform test.su();
  perform test.rec('the list shows it to others', jsonb_array_length(private.community_reviews_impl(w, null, test.uid(1), 20) -> 'reviews') = 1);
  perform public.block_person(test.uid(1), test.uid(2));
  j := private.community_reviews_impl(w, null, test.uid(1), 20);
  perform test.rec('...not to someone who blocks its author; the counts stay', jsonb_array_length(j -> 'reviews') = 0 and (j -> 'vintages' -> 0 ->> 'count')::int = 1);
  perform test.rec('...nor may it then be reported', public.submit_content_report(test.uid(1), 'review', rv, 'spam') = 'not_found');
  perform test.su();
  perform test.rec('...and the author still sees their own', jsonb_array_length(private.community_reviews_impl(w, null, test.uid(2), 20) -> 'reviews') = 1);

  -- ---- a recommendation sent again after a lost answer -----------------------------------------------------------------
  perform test.as_service();
  j := public.recommend_wine_once(test.uid(1), test.uid(3), v, 'Een keer', k);
  perform test.rec('with a key a recommendation arrives, from the person named', not (j ->> 'repeated')::boolean and test.ss_sent(1, 3) = 1);
  perform test.rec('...the same key again: the same id, and nothing new arrives',
    public.recommend_wine_once(test.uid(1), test.uid(3), v, 'Een keer', k) = jsonb_build_object('id', j ->> 'id', 'repeated', true) and test.ss_sent(1, 3) = 1);
  perform test.rec('...a new key: a new one', not (public.recommend_wine_once(test.uid(1), test.uid(3), v, null, gen_random_uuid()) ->> 'repeated')::boolean and test.ss_sent(1, 3) = 2);
  perform test.rec('...the key is the sender''s own: another person''s same key is another submission',
    not (public.recommend_wine_once(test.uid(3), test.uid(1), v, null, k) ->> 'repeated')::boolean and test.ss_sent(3, 1) = 1);
  perform test.su();
  perform test.ss_befriend(1, 9);
  perform test.as_service();
  perform test.rec('...and one submission reaches every friend it is for', not (public.recommend_wine_once(test.uid(1), test.uid(9), v, null, k) ->> 'repeated')::boolean
    and test.ss_sent(1, 9) = 1);
  perform test.rec('without a key, or to someone who is no friend, it is refused',
    test.error_of(format('select public.recommend_wine_once(%L, %L, %L, null, null)', test.uid(1), test.uid(3), v)) like '22023:%'
    and test.error_of(format('select public.recommend_wine_once(%L, %L, %L, null, %L)', test.uid(3), test.uid(9), v, k)) = 'P0001:not_found'
    and test.error_of(format('select public.recommend_wine_once(%L, %L, %L, null, %L)', test.uid(3), test.uid(99), v, k)) = 'P0001:not_found');
  perform test.su();
  perform test.ss_befriend(3, 9);
  perform test.as_service();
  perform test.rec('...and a refusal uses no key up: once they are friends the same one works',
    not (public.recommend_wine_once(test.uid(3), test.uid(9), v, null, k) ->> 'repeated')::boolean and test.ss_sent(3, 9) = 1);
  perform test.su();
  delete from public.wine_recommendations where sender = test.uid(1) and recipient = test.uid(9);
  perform test.as_service();
  perform test.rec('a dismissed one does not come back with its key', (public.recommend_wine_once(test.uid(1), test.uid(9), v, null, k) ->> 'repeated')::boolean and test.ss_sent(1, 9) = 0);
  perform test.su();
  update private.recommendation_sends set created_at = now() - interval '7 days 1 minute' where recipient_id = test.uid(9);
  perform test.as_service();
  perform public.content_reports_purge();
  perform test.su();
  perform test.rec('the delivery notes go after 7 days, not before', (select count(*) from private.recommendation_sends where recipient_id = test.uid(9)) = 0
    and (select count(*) from private.recommendation_sends) = 3);
  insert into private.recommendation_sends (sender_id, recipient_id, key) values (test.uid(1), test.uid(9), k);
  perform test.as_service();
  perform public.block_person(test.uid(1), test.uid(3));
  perform test.su();
  perform test.rec('a block deletes the delivery notes between the two, both ways, and no others',
    (select array_agg(recipient_id) from private.recommendation_sends) = array[test.uid(9)]);
  delete from public.friendships where test.uid(9) in (requester, addressee);

  -- ---- the budget ---------------------------------------------------------------------------------------------------
  perform test.as_service();
  for i in 1..20 loop perform public.submit_content_report(test.uid(7), 'person', test.uid(8), 'spam'); end loop;
  perform test.rec('20 reports a day, then no more', test.error_of(format('select public.submit_content_report(%L, ''person'', %L, ''spam'')', test.uid(7), test.uid(9))) = '54000:rate_limited');
  for i in 1..60 loop perform public.block_person(test.uid(7), test.uid(99)); end loop;
  perform test.rec('60 blocks an hour, then no more', test.error_of(format('select public.block_person(%L, %L)', test.uid(7), test.uid(8))) = '54000:rate_limited');

  -- ---- the admin inbox ------------------------------------------------------------------------------------------------
  j := public.admin_content_reports('new', 100, 0);
  perform test.rec('admins read the open reports, the longest waiting first',
    (j -> 'counts' ->> 'new')::int = jsonb_array_length(j -> 'rows') and (j -> 'counts' ->> 'handled')::int = 0
    and (j -> 'rows' -> 0 ->> 'refId')::uuid = rec and (j -> 'rows' -> 0 ->> 'subjectId')::uuid = test.uid(2)
    and (j -> 'rows' -> 0 ->> 'subjectReporters')::int = 1);
  perform test.rec('...one bounded page', jsonb_array_length(public.admin_content_reports('new', 1, 1) -> 'rows') = 1
    and test.denied('select public.admin_content_reports(''new'', 101, 0)') and test.denied('select public.admin_content_reports(''all'', 10, 0)'));
  c := test.ss_report(rec);
  perform test.rec('an admin marks one handled, with a note', public.admin_set_content_report(c.id, 'handled', test.uid(9), ' Gesproken '));
  c := test.ss_report(rec);
  perform test.rec('...who, when and why are kept', c.status = 'handled' and c.handled_by = test.uid(9) and c.handled_at is not null and c.note = 'Gesproken');
  j := public.admin_content_reports('handled', 100, 0);
  perform test.rec('...and it moves to the handled ones', jsonb_array_length(j -> 'rows') = 1 and j -> 'rows' -> 0 ->> 'note' = 'Gesproken');
  perform test.rec('...it can be reopened', public.admin_set_content_report(c.id, 'new', test.uid(9)) and (test.ss_report(rec)).handled_at is null);
  perform test.rec('...an unknown one is not there', not public.admin_set_content_report(test.uid(9), 'handled', test.uid(9)));
  -- handled, reported again, then the first cannot be reopened beside the second
  c := test.ss_report(test.uid(6));
  perform public.admin_set_content_report(c.id, 'handled', test.uid(9));
  perform public.submit_content_report(test.uid(5), 'person', test.uid(6), 'spam');
  perform test.rec('after it was handled the same person can be reported again', test.ss_reports(5) = 2);
  perform test.rec('...and the old one is not reopened beside it', not public.admin_set_content_report(c.id, 'new', test.uid(9)));

  -- ---- accounts that go, and the term -------------------------------------------------------------------------------
  perform test.su();
  delete from auth.users where id = test.uid(5);
  perform test.rec('a reporter''s account gone: the report stays, without their id',
    (select count(*) from private.content_reports where subject_id = test.uid(6) and reporter_id is null) = 2);
  perform test.rec('...and their blocks and blocks of them go', not exists (select 1 from private.user_blocks where test.uid(5) in (blocker_id, blocked_id)));
  delete from auth.users where id = test.uid(6);
  perform test.rec('the reported account gone: its reports go too', not exists (select 1 from private.content_reports where subject_id = test.uid(6)));
  delete from private.content_reports;
  insert into private.content_reports (subject_id, kind, ref_id, reason, content, status, handled_at, created_at) values
    (test.uid(1), 'person', test.uid(1), 'spam', '{}', 'handled', now() - interval '6 months 1 day', now() - interval '7 months'),
    (test.uid(1), 'person', test.uid(1), 'spam', '{}', 'handled', now() - interval '5 months', now() - interval '7 months'),
    (test.uid(1), 'person', test.uid(1), 'spam', '{}', 'handled', now() - interval '1 day', now() - interval '12 months 1 day'),
    (test.uid(1), 'person', test.uid(1), 'spam', '{}', 'new', null, now() - interval '12 months 1 day'),
    (test.uid(1), 'person', test.uid(1), 'spam', '{}', 'new', null, now() - interval '11 months');
  perform test.as_service();
  perform test.rec('the purge: 6 months after handling, 12 months at the latest', public.content_reports_purge() = 3);
  perform test.su();
  perform test.rec('...the others stay', (select count(*) from private.content_reports) = 2);
end $$;

-- ---- the filter ------------------------------------------------------------------------------------------------------
do $$
declare x text; v uuid; w uuid; pr uuid;
begin
  -- names: refused
  foreach x in array array['fuckface', 'de.klootzak', 'vuile hoer', 'n1gger', 'kankerlijer', 'heil hitler', 'k'||chr(8203)||'lootzak', 'ＦＵＣＫ ＹＯＵ', 'fuckyou', 'fuck_off_99', 'cunt_77', 'kankerhoer', 'KutMarokkaan', 'dirty jew', 'kill.yourself', 'faggot'] loop
    perform test.rec('refused as a name: ' || x, private.text_is_objectionable(x, true));
  end loop;
  -- names people have, and words that only look like one
  foreach x in array array['Dick de Cock', 'Burak Kut', 'Ralf Fücks', 'Jan Kok', 'Lul Hassan', 'Nazi Boni', 'Kike', 'Hoerman', 'Slettebø', 'Neger', 'Scunthorpe', 'Assche', 'Van Kutsem', 'Fagot', 'Penistone', 'Wanke',
    'Hoer', 'Ernst Hoer', 'Slet', 'Fuck', 'Fucks', 'Fucker', 'Leonhard Fucks', 'fuckyoung', 'Wanker', 'Porn', 'Porntip', 'Hitler Saltos', 'Penis', 'Slut',
    'AykutTurk', 'aykutturk', 'Kutturk', 'korkutturkmen', 'orkutturk', 'KorkutTurkmen', 'aykut_turk', 'cateringhomo', 'cateringhomolka', 'cateringturk', 'Pickering Homola', null, ''] loop
    perform test.rec('allowed as a name: ' || coalesce(x, '(none)'), not private.text_is_objectionable(x, true));
  end loop;
  -- notes and reviews: slurs and calls to self-harm only
  foreach x in array array['ga dood kankerhoer', 'Go kill yourself', 'jij vuile jood', 'nigger', 'maak jezelf dood', 'Heil Hitler!'] loop
    perform test.rec('refused in a note: ' || x, private.text_is_objectionable(x, false));
  end loop;
  foreach x in array array['Fucking lekker, wat een klootzak van een fles', 'Fat Bastard Chardonnay', 'Bitch Grenache', 'Le Vin de Merde', 'Négrette', 'Negroamaro', 'Pisse-Dru', 'Maine Coon op het etiket', 'Faggots and peas', 'Mijn vader heeft kanker', '1er Cru 1975, 13.5%', 'een homo sapiens', 'râpé',
    'a faggot of vine cuttings', 'you would kill yourself for another glass', 'I could kill yourself-made wine jokes', 'The cork was dirty. Jewish wedding wine', 'Slet, porn, penis', 'voor Aykut Türk en cateringhomo'] loop
    perform test.rec('allowed in a note: ' || x, not private.text_is_objectionable(x, false));
  end loop;

  perform test.as_user(3);
  perform test.rec('an account name is refused, also straight through the API',
    test.error_of(format('update public.profiles set handle = ''klootzak'' where id = %L', test.uid(3))) = '23514:objectionable_name');
  perform test.rec('...a display name too', test.error_of(format('update public.profiles set display_name = ''Fuck You'' where id = %L', test.uid(3))) = '23514:objectionable_name');
  perform test.rec('...an ordinary one is kept', test.affected(format('update public.profiles set display_name = ''Dick Kok'', handle = ''dick.kok'' where id = %L', test.uid(3))) = 1);
  perform test.su();
  alter table public.profiles disable trigger profiles_name_guard;
  update public.profiles set display_name = 'Klootzak' where id = test.uid(3);
  alter table public.profiles enable trigger profiles_name_guard;
  perform test.as_user(3);
  perform test.rec('a name from before the filter locks nobody out: the rest can still change',
    test.affected(format('update public.profiles set display_name = ''Klootzak'', handle = ''dick'', locale = ''nl'' where id = %L', test.uid(3))) = 1);

  -- signing up: the name a sign-in brings is copied into the profile (handle_new_user), and never stops the sign-up
  perform test.su();
  insert into auth.users (id, email, raw_user_meta_data) values
    (test.uid(21), 'user21@example.test', '{"display_name": "Fuck You"}'),
    (test.uid(22), 'user22@example.test', '{"display_name": "  Leonhard Fucks "}'),
    (test.uid(23), 'user23@example.test', '{}');
  perform test.rec('someone signs up with a refused name: the account is made, the name is left empty',
    (select count(*) from public.profiles where id = test.uid(21) and display_name is null) = 1);
  perform test.rec('...an ordinary name is kept, and none stays none',
    (select display_name from public.profiles where id = test.uid(22)) = 'Leonhard Fucks'
    and (select count(*) from public.profiles where id = test.uid(23) and display_name is null) = 1);
  alter function private.text_is_objectionable(text, boolean) rename to text_is_objectionable_away;
  insert into auth.users (id, email, raw_user_meta_data) values (test.uid(24), 'user24@example.test', '{"display_name": "Anna"}');
  alter function private.text_is_objectionable_away(text, boolean) rename to text_is_objectionable;
  perform test.rec('...and when the filter itself fails, the sign-up still goes through, without a name',
    (select count(*) from public.profiles where id = test.uid(24) and display_name is null) = 1);

  insert into public.producers (name, country_code, status, origin) values ('Domaine F', 'FR', 'canonical', 'verified') returning id into pr;
  insert into public.wines (producer_id, name, wine_type, country_code, status, origin) values (pr, 'F', 'red', 'FR', 'canonical', 'verified') returning id into w;
  insert into public.wine_vintages (wine_id, year) values (w, 2019) returning id into v;
  perform test.ss_befriend(3, 9);
  perform test.as_user(3);
  perform test.rec('a recommendation''s note is refused', test.error_of(format('select public.recommend_wine(%L, %L, ''voor jou, kankerhoer'')', test.uid(9), v)) = '23514:objectionable_text');
  perform test.rec('...an ordinary one goes', public.recommend_wine(test.uid(9), v, 'Fucking lekker') is not null);
end $$;
rollback;
