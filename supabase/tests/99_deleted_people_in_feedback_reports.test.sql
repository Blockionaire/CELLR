-- Migration 0088: a report that came in as feedback goes when the account of the person it is about goes, in the last
-- check before the sign-in is deleted (account_deletion_ready) and in the daily purge (content_reports_purge); no other
-- feedback ever does. And one person who holds everything the releases 0085, 0086, 0087 and 0088 keep about people,
-- deleted step by step. One transaction: now() is the same moment throughout. Two deletions at once:
-- scripts/db-account-deletion-concurrency.sh.
begin;
-- A report as the apps send it (features/report/report.ts): p_words are the reporter's own, from the app only.
create function test.fr_text(p_app text, p_kind text, p_author text, p_words text default null) returns text
  language sql immutable as $$
  select 'Content report from the ' || p_app || '''s Report action.' || E'\nkind: ' || p_kind
         || E'\nid: 0b9f2a52-6a1d-4d57-9a10-6a3a5b2c7d11\nauthor: ' || p_author
         || E'\nhousehold: 5b1d2a52-6a1d-4d57-9a10-6a3a5b2c7d22'
         || coalesce(E'\nreason: offensive\n\n' || p_words, '')
$$;
create function test.fr_add(p_from int, p_text text, p_location text, p_category text default 'other',
                            p_device text default null) returns uuid language plpgsql security definer as $$
declare i uuid;
begin
  insert into public.beta_feedback (user_id, category, message, location, device)
  values (test.uid(p_from), p_category, p_text, p_location, p_device) returning id into i;
  return i;
end $$;
create function test.fr_left(ids uuid[]) returns int language sql security definer as $$
  select count(*)::int from public.beta_feedback where id = any (ids)
$$;
create function test.fr_steps(u uuid) returns int language plpgsql as $$
declare n int := 0; f text[];
begin
  loop
    f := public.account_files_take(u, 50);
    if cardinality(f) > 0 then perform public.account_files_done(u, f); end if;
    n := n + 1;
    exit when (public.account_deletion_step(u, 50) ->> 'done')::boolean or n > 100;
  end loop;
  return n;
end $$;
grant execute on all functions in schema test to public;

do $$
declare
  h1 uuid; h2 uuid; h3 uuid; code text; w1 uuid; v1 uuid; w2 uuid; v2 uuid; b uuid; tasted uuid;
  about uuid[]; kept uuid[]; mine uuid; other_way uuid; odd uuid; ordinary uuid; r jsonb; steps int; files text[];
  shape text; a text := test.uid(1)::text;
begin
  perform test.mk_users(6);

  -- ---- who may call ---------------------------------------------------------------------------------------------------
  perform test.as_service();
  perform test.rec('feedback reports: not even the server calls the two functions itself',
    test.denied('select private.drop_feedback_reports(null, null)')
    and test.denied('select private.feedback_report_author(f) from public.beta_feedback f'));
  perform test.as_user(1);
  perform test.rec('...nor a signed-in person', test.denied(format('select private.drop_feedback_reports(%L, 10)', test.uid(2)))
    and test.denied(format('select public.account_deletion_ready(%L)', test.uid(2)))
    and test.denied('select public.content_reports_purge()'));

  -- ---- which rows are reports, and about whom -------------------------------------------------------------------------
  perform test.su();
  about := array[test.fr_add(2, test.fr_text('website', 'tasting', a), 'report: tasting'),
                 test.fr_add(2, test.fr_text('app', 'photo', a, 'He did it again.'), 'report: photo')];
  perform test.rec('a report from the website and one from the app say whom they are about',
    (select count(*) from public.beta_feedback x where x.id = any (about) and private.feedback_report_author(x) = test.uid(1)) = 2);
  delete from public.beta_feedback;

  -- ---- one person who holds it all ------------------------------------------------------------------------------------
  -- user 1 shares h1 with 2 (its owner) and 3, and is alone in h2; user 3 is alone in h3
  perform test.as_user(2); h1 := public.create_household('Shared'); code := public.create_invite(h1);
  perform test.as_user(1); perform public.join_household(code); h2 := public.create_household('Mine');
  perform test.as_user(3); perform public.join_household(code); h3 := public.create_household('Three');
  perform test.su();
  insert into public.producers (name, country_code, owner_household_id) values ('Shared', 'FR', h1), ('Mine', 'FR', h2);
  insert into public.wines (producer_id, name, wine_type, country_code, owner_household_id)
    select id, name, 'red', 'FR', owner_household_id from public.producers where owner_household_id in (h1, h2);
  select id into w1 from public.wines where owner_household_id = h1;
  select id into w2 from public.wines where owner_household_id = h2;
  insert into public.wine_vintages (wine_id, year) values (w1, 2019) returning id into v1;
  insert into public.wine_vintages (wine_id, year) values (w2, 2019) returning id into v2;
  -- content (0085): a photo and a note in each household, and a tasting with words
  perform test.as_user(1);
  insert into public.bottle_images (household_id, side, original_path)
    values (h1, 'front', h1 || '/one/a.jpg'), (h2, 'front', h2 || '/one/b.jpg');
  insert into public.bottles (household_id, vintage_id, notes) values (h1, v1, 'one''s words') returning id into b;
  insert into public.tastings (household_id, vintage_id, bottle_id, score, note) values (h1, v1, b, 4, 'one''s tasting')
    returning id into tasted;
  -- blocks both ways, reports about them and by them (0086)
  perform test.as_service();
  perform public.block_person(test.uid(1), test.uid(3));
  perform public.block_person(test.uid(2), test.uid(1));
  perform public.submit_content_report(test.uid(2), 'person', test.uid(1), 'harassment', 'about one');
  perform public.submit_content_report(test.uid(3), 'note', tasted, 'offensive', null);
  perform public.submit_content_report(test.uid(1), 'person', test.uid(3), 'spam', 'one''s own words');
  -- live claims to pay for a profile or a value (0087): in the household that goes, and in the one that stays
  r := public.claim_ai_spend(test.uid(1), h2, v2, 'profile');
  perform test.rec('everything at once: user 1 holds a live claim in the household that will go', (r ->> 'granted')::boolean);
  r := public.claim_ai_spend(test.uid(1), h1, v1, 'value');
  perform test.rec('...and one in the household that stays', (r ->> 'granted')::boolean);
  -- reports about user 1 that came in as feedback (0088)
  about := array[
    test.fr_add(2, test.fr_text('website', 'photo', a), 'report: photo'),
    test.fr_add(2, test.fr_text('app', 'photo', a, 'One did it, and four laughed.'), 'report: photo'),
    test.fr_add(3, test.fr_text('app', 'tasting', a, 'Rude.'), 'report: tasting'),
    -- the last fixed line may also be the end of the text
    test.fr_add(3, split_part(test.fr_text('website', 'tasting', a), E'\nhousehold', 1), 'report: tasting')];
  -- reports about others: one by user 1 (their own feedback), one that only mentions user 1 in the reporter's words
  mine := test.fr_add(1, test.fr_text('app', 'photo', test.uid(2)::text, 'one''s feedback'), 'report: photo');
  other_way := test.fr_add(2, test.fr_text('app', 'photo', test.uid(3)::text, E'See also\nauthor: ' || a || E'\n'), 'report: photo');

  -- ---- feedback that is no report of the apps, whatever it says ---------------------------------------------------------
  shape := test.fr_text('website', 'photo', a);
  kept := array[
    other_way,
    test.fr_add(4, 'author: ' || a || ' is a name I saw somewhere', null),
    test.fr_add(4, 'author: ' || a || ' is a name I saw somewhere', 'report: photo'),
    test.fr_add(4, E'kind: photo\nid: x\nauthor: ' || a, 'report: photo'),
    test.fr_add(4, shape, null),
    test.fr_add(4, shape, 'scan'),
    test.fr_add(4, shape, 'report: tasting'),
    test.fr_add(4, shape, 'report: photo '),
    test.fr_add(4, shape, 'Report: photo'),
    test.fr_add(4, shape, 'report: photo', 'bug'),
    test.fr_add(4, shape, 'report: photo', 'other', 'iPhone'),
    test.fr_add(4, 'Look at this: ' || shape, 'report: photo'),
    test.fr_add(4, E'Look at this:\n' || shape, 'report: photo'),
    test.fr_add(4, replace(shape, E'\n', ' '), 'report: photo'),
    test.fr_add(4, replace(shape, 'author: ', 'author:  '), 'report: photo'),
    test.fr_add(4, replace(shape, 'author: ', E'author: ' || test.uid(3)::text || E'\nauthor: '), 'report: photo'),
    test.fr_add(4, replace(shape, a, a || '0'), 'report: photo'),
    test.fr_add(4, replace(shape, a, 'not-an-id'), 'report: photo'),
    test.fr_add(4, replace(shape, 'website''s', 'websites'), 'report: photo'),
    test.fr_add(4, test.fr_text('website', 'person', a), 'report: person')];
  ordinary := test.fr_add(4, 'The scanner is slow on my phone.', 'scan', 'bug', 'iPhone');
  kept := kept || ordinary;

  -- ---- step by step ---------------------------------------------------------------------------------------------------
  r := public.account_deletion_step(test.uid(1), 50);
  perform test.rec('step 1 claims the household only they are in; the reports stay for now',
    r = '{"done": false, "claimed": 1}'::jsonb and test.fr_left(about) = 4);
  r := public.account_deletion_step(test.uid(1), 50);
  perform test.rec('step 2 takes its photo', (r ->> 'photos')::int = 1 and (r ->> 'household')::uuid = h2);
  r := public.account_deletion_ready(test.uid(1));
  perform test.rec('a last check too early is not ready, and takes no report', not (r ->> 'ready')::boolean and test.fr_left(about) = 4);
  r := public.account_deletion_step(test.uid(1), 50);
  perform test.rec('step 3 deletes that household, its live claim to pay with it', (r ->> 'deleted')::boolean);
  perform test.su();
  perform test.rec('...the claim in the shared household is still there',
    (select count(*) from private.ai_spend_claims) = 1 and exists (select 1 from private.ai_spend_claims where household_id = h1));
  perform test.as_service();
  r := public.account_deletion_step(test.uid(1), 50);
  perform test.rec('step 4 takes their photo in the shared household', (r ->> 'photos')::int = 1);
  r := public.account_deletion_step(test.uid(1), 50);
  perform test.rec('step 5 takes their note', (r ->> 'notes')::int = 1);
  r := public.account_deletion_step(test.uid(1), 50);
  perform test.rec('then the steps are done', r = '{"done": true}'::jsonb);
  r := public.account_deletion_ready(test.uid(1));
  perform test.rec('files still to remove: not ready, and no report taken',
    not (r ->> 'ready')::boolean and (r -> 'left' ->> 'files')::int = 2 and test.fr_left(about) = 4);
  files := public.account_files_take(test.uid(1), 50);
  perform public.account_files_done(test.uid(1), files);
  r := public.account_deletion_ready(test.uid(1));
  perform test.rec('the last check is ready, with the answer it always had',
    (r ->> 'ready')::boolean and (r ->> 'started')::boolean and r -> 'stuck' = '[]'::jsonb
    and (select array_agg(k order by k) from jsonb_object_keys(r) k) = array['left', 'ready', 'started', 'stuck']);
  perform test.rec('...and the reports about them that came in as feedback are gone, from the web and the app, all four',
    test.fr_left(about) = 0);
  perform test.rec('...the report they sent themselves is still there: it goes with their account', test.fr_left(array[mine]) = 1);
  perform test.rec('...and no other feedback was touched, whatever it says', test.fr_left(kept) = cardinality(kept));
  perform test.rec('...a second check at once is ready too', (public.account_deletion_ready(test.uid(1)) ->> 'ready')::boolean);
  perform test.su();
  delete from auth.users where id = test.uid(1);
  perform test.rec('the sign-in goes: their blocks both ways and the reports about them go, their own report stays without them',
    not exists (select 1 from private.user_blocks where test.uid(1) in (blocker_id, blocked_id))
    and (select count(*) from private.content_reports) = 1
    and exists (select 1 from private.content_reports where reporter_id is null and subject_id = test.uid(3) and detail = 'one''s own words'));
  perform test.rec('...the feedback they sent goes, with the report in it', test.fr_left(array[mine]) = 0);
  perform test.rec('...the claim in the shared household stays: it names no person, and ends by itself',
    exists (select 1 from private.ai_spend_claims where household_id = h1 and vintage_id = v1 and kind = 'value'));
  perform test.rec('...their tasting is gone; the bottle stays, without their note',
    not exists (select 1 from public.tastings where id = tasted)
    and exists (select 1 from public.bottles where id = b and notes is null));
  perform test.rec('...nothing of the deletion is left over', not exists (select 1 from private.account_deletions)
    and not exists (select 1 from private.household_closures) and not exists (select 1 from private.storage_deletions));
  perform test.rec('...and nothing else in the database names them in a report the apps sent',
    not exists (select 1 from public.beta_feedback x where private.feedback_report_author(x) = test.uid(1)));

  -- ---- the daily purge ------------------------------------------------------------------------------------------------
  -- a report sent after the account was gone (a phone that still showed the photo), and one about someone who is here
  odd := test.fr_add(2, test.fr_text('app', 'photo', a, 'Sent too late.'), 'report: photo');
  perform test.as_service();
  perform test.rec('the purge takes a report about someone who has no account any more, and counts it', public.content_reports_purge() = 1);
  perform test.rec('...that one only', test.fr_left(array[odd]) = 0 and test.fr_left(kept) = cardinality(kept));
  perform test.rec('...a second time there is nothing left to take', public.content_reports_purge() = 0);

  -- ---- a deletion that is refused keeps the reports ----------------------------------------------------------------------
  -- user 2 is the only owner of Shared, with 3 in it: the last check is stuck, and the sign-in stays
  odd := test.fr_add(3, test.fr_text('app', 'photo', test.uid(2)::text, 'Look at two.'), 'report: photo');
  steps := test.fr_steps(test.uid(2));
  r := public.account_deletion_ready(test.uid(2));
  perform test.rec('someone who cannot leave yet does not lose the reports about them by trying',
    not (r ->> 'ready')::boolean and jsonb_array_length(r -> 'stuck') = 1 and test.fr_left(array[odd]) = 1);
  perform test.rec('...nor does a check for a deletion that never started', test.fr_left(array[other_way]) = 1
    and not (public.account_deletion_ready(test.uid(3)) ->> 'ready')::boolean and test.fr_left(array[other_way]) = 1);

  -- ---- a deletion never fails because of a report --------------------------------------------------------------------
  odd := test.fr_add(2, test.fr_text('app', 'photo', test.uid(5)::text, 'Stubborn.'), 'report: photo');
  perform test.su();
  create function test.fr_refuse() returns trigger language plpgsql as 'begin raise exception ''no''; end';
  create trigger fr_refuse before delete on public.beta_feedback for each row execute function test.fr_refuse();
  perform test.as_service();
  steps := test.fr_steps(test.uid(5));
  perform test.rec('reports that cannot be removed do not stop a deletion',
    (public.account_deletion_ready(test.uid(5)) ->> 'ready')::boolean and test.fr_left(array[odd]) = 1);
  perform test.su();
  drop trigger fr_refuse on public.beta_feedback;
  delete from auth.users where id = test.uid(5);
  perform test.as_service();
  perform test.rec('...and the purge takes them after all', public.content_reports_purge() = 1 and test.fr_left(array[odd]) = 0);

  -- ---- nobody reaches another person's feedback ---------------------------------------------------------------------
  -- user 6 types the whole form about user 4 by hand: when 4 goes, 6 loses that row of their own, and nobody else a word
  odd := test.fr_add(6, test.fr_text('website', 'photo', test.uid(4)::text), 'report: photo');
  ordinary := test.fr_add(2, 'author: ' || test.uid(4)::text || ' and I like this app', 'report: photo');
  steps := test.fr_steps(test.uid(4));
  perform test.rec('a form typed by hand can only make its writer''s own row go',
    (public.account_deletion_ready(test.uid(4)) ->> 'ready')::boolean
    and test.fr_left(array[odd]) = 0 and test.fr_left(array[ordinary, other_way]) = 2);
end $$;
rollback;
