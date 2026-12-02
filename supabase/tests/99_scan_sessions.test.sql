-- 0060: Scanner 2.0. Plans and batch sessions are for the service role only and hold counts, never text; a batch
-- takes 30 different photos and no more (20 on the screen and 10 retakes), each read at most 3 times; the 'premium' policy lets Premium and the intro allowance through and nobody else;
-- bottles are added once per key, as the signed-in person, and a refused insert leaves no key behind.
begin;
-- a readable item id per photo number
create function test.it(n int) returns uuid language sql immutable as
  $f$ select ('cccccccc-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $f$;
grant execute on function test.it(int) to public;
do $$
declare
  h1 uuid; h2 uuid; code text; p uuid; w uuid; v uuid; c1 uuid; rack uuid;
  r jsonb; s1 uuid; s2 uuid; s3 uuid; t text; n int; i int; ids1 jsonb; before bigint;
  img1 uuid; img2 uuid; img3 uuid;
  -- what a scan answers, in short: the stored photo, what was read, the wines it may be
  ans  jsonb := '{"image":{"id":"i1"},"outcome":"new","facts":{"producer":"Domaine Lot","name":"Vingt"},"matches":[],"reason":null}';
  ans2 jsonb := '{"image":{"id":"i3"},"outcome":"unread","facts":null,"matches":[],"reason":"not-a-label"}';
  k1 uuid := '11111111-1111-4111-8111-111111111111';
  k2 uuid := '22222222-2222-4222-8222-222222222222';
  k3 uuid := '33333333-3333-4333-8333-333333333333';
  hash_a text := repeat('a', 64);
  hash_b text := repeat('b', 64);
  sum5 jsonb := '{"winesAdded":3,"bottlesAdded":5,"skipped":1,"failed":0,"photosContributed":2}';
  placed jsonb := '{"placed":0,"unplaced":2}';
  rows2 jsonb;
begin
  perform test.mk_users(4);
  perform test.as_user(1); h1 := public.create_household('Scan 1'); code := public.create_invite(h1);
  perform test.as_user(2); perform public.join_household(code);     -- users 1 and 2 share household 1
  perform test.as_user(3); h2 := public.create_household('Scan 2'); -- user 3 is a stranger; user 4 has no household

  perform test.as_user(1);
  insert into public.producers (name, country_code, owner_household_id) values ('Domaine Lot', 'FR', h1) returning id into p;
  insert into public.wines (producer_id, name, wine_type, country_code, owner_household_id)
    values (p, 'Vingt', 'red', 'FR', h1) returning id into w;
  insert into public.wine_vintages (wine_id, year) values (w, 2020) returning id into v;
  insert into public.cellars (household_id, name) values (h1, 'Cellar') returning id into c1;
  insert into public.cellar_locations (cellar_id, household_id, label, grid_rows, grid_cols) values (c1, h1, 'Rack', 2, 3) returning id into rack;
  rows2 := jsonb_build_array(jsonb_build_object('vintage_id', v, 'format_ml', 750),
                             jsonb_build_object('vintage_id', v, 'format_ml', 1500, 'purchase_price_cents', 1250, 'currency', 'EUR'));

  -- ---- nobody but the service role reaches plans and sessions ---------------------------------------------------
  perform test.rec('a signed-in person cannot start a session, even for themselves',
    test.denied(format('select public.scan_session_start(%L, %L, ''open'', 0)', h1, test.uid(1))));
  perform test.rec('nor note, record or complete one',
    test.denied(format('select public.scan_session_note(%L, %L, %L, %L)', k1, h1, test.uid(1), k2))
    and test.denied(format('select public.scan_session_record(%L, %L, %L, %L, ''model'')', k1, h1, test.uid(1), k2))
    and test.denied(format('select public.scan_session_complete(%L, %L, %L, %L::jsonb)', k1, h1, test.uid(1), sum5)));
  perform test.rec('nor ask what a batch''s photos were answered',
    test.denied(format('select public.scan_session_items(%L, %L, %L)', k1, h1, test.uid(1))));
  perform test.rec('nor read or set a plan, nor run the purge',
    test.denied(format('select public.scan_plan_of(%L)', h1))
    and test.denied(format('select public.scan_plan_set(%L, ''premium'')', h1))
    and test.denied('select public.scan_sessions_purge()'));
  perform test.rec('nor read or write the tables themselves',
    test.cannot_read('select * from private.household_scan_plans')
    and test.cannot_read('select * from private.scan_sessions')
    and test.cannot_read('select * from private.scan_session_items')
    and test.cannot_read('select * from private.bottle_add_requests')
    and test.denied(format('insert into private.household_scan_plans (household_id, plan) values (%L, ''premium'')', h1))
    and test.denied(format('insert into private.scan_sessions (household_id, created_by) values (%L, %L)', h1, test.uid(1))));
  perform test.as_anon();
  perform test.rec('visitors can do none of it',
    test.denied(format('select public.scan_session_start(%L, %L, ''open'', 0)', h1, test.uid(1)))
    and test.denied(format('select public.scan_plan_of(%L)', h1))
    and test.denied(format('select public.bottle_add_lookup(%L, %L)', h1, k1))
    and test.denied(format('select public.bottle_adds_known(%L, %L::uuid[])', h1, array[k1]))
    and test.denied(format('select public.scan_session_items(%L, %L, %L)', k1, h1, test.uid(1)))
    and test.denied(format('select public.add_bottles_once(%L, %L, %L, %L::jsonb, %L::jsonb)', h1, k1, hash_a, rows2, placed))
    and test.cannot_read('select * from private.scan_sessions'));

  -- ---- policy open: everyone in the household, nobody outside it ------------------------------------------------
  perform test.as_service();
  perform test.rec('even the service role cannot touch the tables directly, only through the functions',
    test.denied('select count(*) from private.scan_sessions')
    and test.denied(format('update private.household_scan_plans set plan = ''premium'' where household_id = %L', h1)));
  perform test.rec('a household without a row is free, and reading does not create the row',
    public.scan_plan_of(h1) = '{"plan":"free","batchesStarted":0}'::jsonb);
  perform test.su();
  perform test.rec('(no plan row was written by reading)', (select count(*) from private.household_scan_plans) = 0);
  perform test.as_service();

  r := public.scan_session_start(h1, test.uid(3), 'open', 0);
  perform test.rec('a stranger cannot start a batch in someone else''s household',
    r = '{"ok":false,"reason":"not_member"}'::jsonb);
  perform test.rec('nor someone without any household',
    public.scan_session_start(h1, test.uid(4), 'open', 0)->>'reason' = 'not_member');
  perform test.rec('an unknown policy or a silly allowance is refused',
    test.denied(format('select public.scan_session_start(%L, %L, ''vip'', 0)', h1, test.uid(1)))
    and test.denied(format('select public.scan_session_start(%L, %L, ''open'', -1)', h1, test.uid(1)))
    and test.denied(format('select public.scan_session_start(%L, %L, ''premium'', 101)', h1, test.uid(1)))
    and test.denied(format('select public.scan_session_start(%L, %L, null, 0)', h1, test.uid(1))));

  r := public.scan_session_start(h1, test.uid(1), 'open', 0);
  s1 := (r->>'id')::uuid;
  perform test.rec('policy open: a member starts a batch of 20, good for 7 days',
    (r->>'ok')::boolean and (r->>'limit')::int = 20 and not (r->>'reused')::boolean
    and (r->>'expiresAt')::timestamptz between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour');
  r := public.scan_session_start(h1, test.uid(1), 'open', 0);
  perform test.rec('starting again before any photo hands the same batch back', (r->>'id')::uuid = s1 and (r->>'reused')::boolean);
  perform test.rec('policy open does not use up the intro count', (public.scan_plan_of(h1)->>'batchesStarted')::int = 0);
  r := public.scan_session_start(h1, test.uid(2), 'open', 0);
  s2 := (r->>'id')::uuid;
  perform test.rec('another member gets a batch of their own', (r->>'ok')::boolean and s2 <> s1);

  -- ---- a session is its starter's, in its household ------------------------------------------------------------
  perform test.rec('another member of the household cannot add to it',
    public.scan_session_note(s1, h1, test.uid(2), test.it(1)) = 'not_found');
  perform test.rec('nor a stranger, with their own household or with the session''s',
    public.scan_session_note(s1, h2, test.uid(3), test.it(1)) = 'not_found'
    and public.scan_session_note(s1, h1, test.uid(3), test.it(1)) = 'not_found');
  perform test.rec('nor the starter under another household',
    public.scan_session_note(s1, h2, test.uid(1), test.it(1)) = 'not_found');
  perform test.rec('a session that does not exist is not found', public.scan_session_note(k3, h1, test.uid(1), test.it(1)) = 'not_found');
  perform test.rec('nor can a stranger record against it or complete it',
    not public.scan_session_record(s1, h2, test.uid(3), test.it(1), 'model')
    and public.scan_session_complete(s1, h2, test.uid(3), sum5)->>'reason' = 'not_found'
    and public.scan_session_complete(s1, h1, test.uid(2), sum5)->>'reason' = 'not_found');
  perform test.su();
  perform test.rec('none of those attempts took a place',
    (select photo_count = 0 and readings = 0 from private.scan_sessions where id = s1)
    and (select count(*) from private.scan_session_items where session_id = s1) = 0);
  perform test.as_service();

  -- ---- counting: one step per reading, never twice -------------------------------------------------------------
  perform test.rec('a photo takes a place', public.scan_session_note(s1, h1, test.uid(1), test.it(1)) = 'ok');
  perform test.rec('and is answered by the model once', public.scan_session_record(s1, h1, test.uid(1), test.it(1), 'model'));
  perform test.rec('a second answer for the same reading is not counted',
    not public.scan_session_record(s1, h1, test.uid(1), test.it(1), 'model')
    and not public.scan_session_record(s1, h1, test.uid(1), test.it(1), 'cache')
    and not public.scan_session_record(s1, h1, test.uid(1), test.it(1), 'none'));
  perform test.rec('a photo that was never kept gives its place back, once',
    public.scan_session_note(s1, h1, test.uid(1), test.it(2)) = 'ok'
    and public.scan_session_record(s1, h1, test.uid(1), test.it(2), 'void')
    and not public.scan_session_record(s1, h1, test.uid(1), test.it(2), 'void'));
  perform test.su();
  perform test.rec('(the place is free again: one photo, one reading)',
    (select photo_count = 1 and readings = 1 and pending = 0 from private.scan_sessions where id = s1)
    and not exists (select 1 from private.scan_session_items where session_id = s1 and item = test.it(2)));
  perform test.as_service();
  perform test.rec('cache and text answers are counted apart; "none" counts nothing',
    public.scan_session_note(s1, h1, test.uid(1), test.it(2)) = 'ok' and public.scan_session_record(s1, h1, test.uid(1), test.it(2), 'cache')
    and public.scan_session_note(s1, h1, test.uid(1), test.it(3)) = 'ok' and public.scan_session_record(s1, h1, test.uid(1), test.it(3), 'text')
    and public.scan_session_note(s1, h1, test.uid(1), test.it(4)) = 'ok' and public.scan_session_record(s1, h1, test.uid(1), test.it(4), 'none'));
  perform test.rec('an answer for a photo the batch does not know is not counted',
    public.scan_session_note(s1, h1, test.uid(1), test.it(5)) = 'ok'
    and not public.scan_session_record(s1, h1, test.uid(1), test.it(99), 'model')
    and public.scan_session_record(s1, h1, test.uid(1), test.it(5), 'none'));
  perform test.rec('an unknown kind is refused',
    test.denied(format('select public.scan_session_record(%L, %L, %L, %L, ''magic'')', s1, h1, test.uid(1), test.it(1))));
  perform test.su();
  perform test.rec('the session holds exactly that',
    (select photo_count = 5 and readings = 5 and pending = 0 and model_calls = 1 and cache_hits = 1 and text_hits = 1
       from private.scan_sessions where id = s1));
  perform test.as_service();

  -- ---- reading a photo again is not a new photo, and is bounded ------------------------------------------------
  perform test.rec('the same photo read again (a paid retry) is taken',
    public.scan_session_note(s1, h1, test.uid(1), test.it(1)) = 'ok' and public.scan_session_record(s1, h1, test.uid(1), test.it(1), 'model'));
  perform test.rec('and a third time', public.scan_session_note(s1, h1, test.uid(1), test.it(1)) = 'ok'
    and public.scan_session_record(s1, h1, test.uid(1), test.it(1), 'model'));
  perform test.rec('the fourth reading of one photo is refused', public.scan_session_note(s1, h1, test.uid(1), test.it(1)) = 'too_many');
  perform test.rec('a voided retry gives only the reading back, not the photo''s place',
    public.scan_session_note(s1, h1, test.uid(1), test.it(2)) = 'ok' and public.scan_session_record(s1, h1, test.uid(1), test.it(2), 'void'));
  perform test.su();
  perform test.rec('re-reading did not count as new photos: still 5, with 7 readings and 3 model calls',
    (select photo_count = 5 and readings = 7 and model_calls = 3 from private.scan_sessions where id = s1)
    and (select readings = 3 from private.scan_session_items where session_id = s1 and item = test.it(1))
    and (select readings = 1 from private.scan_session_items where session_id = s1 and item = test.it(2)));
  perform test.as_service();

  -- ---- the cap of 30 different photos (20 on the screen, 10 retakes) --------------------------------------------------------------------------
  n := 0;
  for i in 6..45 loop
    if public.scan_session_note(s1, h1, test.uid(1), test.it(i)) = 'ok' then
      n := n + 1;
      perform public.scan_session_record(s1, h1, test.uid(1), test.it(i), 'none');
    end if;
  end loop;
  perform test.rec('of 40 more photos exactly 25 get in: 30 in all', n = 25);
  perform test.rec('the 31st different photo is refused as full', public.scan_session_note(s1, h1, test.uid(1), test.it(77)) = 'full');
  perform test.rec('a photo already in a full batch can still be read again',
    public.scan_session_note(s1, h1, test.uid(1), test.it(20)) = 'ok' and public.scan_session_record(s1, h1, test.uid(1), test.it(20), 'model'));
  perform test.su();
  perform test.rec('the count stopped at 30', (select photo_count = 30 from private.scan_sessions where id = s1)
    and (select count(*) from private.scan_session_items where session_id = s1) = 30);
  perform test.rec('and the tables themselves refuse a 31st photo or a 4th reading, whoever writes',
    test.denied(format('update private.scan_sessions set photo_count = 31 where id = %L', s1))
    and test.denied(format('update private.scan_session_items set readings = 4 where session_id = %L and item = %L', s1, test.it(1))));
  perform test.rec('nor can the counters pass the readings',
    test.denied(format('update private.scan_sessions set model_calls = 91 where id = %L', s1)));
  perform test.as_service();

  -- ---- the answer of a reading is kept with its photo, so it can be asked again instead of paid again ----------
  perform test.su();
  insert into public.bottle_images (household_id, side, original_path) values (h1, 'front', h1::text || '/s1/original.jpg') returning id into img1;
  insert into public.bottle_images (household_id, side, original_path) values (h2, 'front', h2::text || '/s2/original.jpg') returning id into img2;
  insert into public.bottle_images (household_id, side, original_path) values (h1, 'front', h1::text || '/s3/original.jpg') returning id into img3;
  perform test.as_service();
  r := public.scan_session_items(s1, h1, test.uid(1));
  perform test.rec('the starter''s server asks for the photos of the batch: all 30, none with an answer yet',
    (r->>'ok')::boolean and r->>'status' = 'open' and (r->>'pending')::int = 0 and jsonb_array_length(r->'items') = 30
    and not exists (select 1 from jsonb_array_elements(r->'items') e where e->'result' <> 'null'::jsonb));
  -- (each step is its own statement: SQL does not promise the order of AND)
  perform test.rec('a reading is taken and settled with its answer',
    public.scan_session_note(s1, h1, test.uid(1), test.it(2)) = 'ok'
    and public.scan_session_record(s1, h1, test.uid(1), test.it(2), 'model', img1, ans));
  perform test.rec('and the answer is kept with the photo',
    (select e->'result' from jsonb_array_elements(public.scan_session_items(s1, h1, test.uid(1))->'items') e where e->>'item' = test.it(2)::text) = ans
    and (select (e->>'readings')::int = 2 from jsonb_array_elements(public.scan_session_items(s1, h1, test.uid(1))->'items') e
          where e->>'item' = test.it(2)::text));
  perform test.rec('(a later reading whose model call failed is settled without an answer)',
    public.scan_session_note(s1, h1, test.uid(1), test.it(2)) = 'ok'
    and public.scan_session_record(s1, h1, test.uid(1), test.it(2), 'model'));
  perform test.rec('it leaves the earlier answer alone', (select e->'result' from jsonb_array_elements(public.scan_session_items(s1, h1, test.uid(1))->'items') e where e->>'item' = test.it(2)::text) = ans);
  perform test.rec('(a reading settled with an answer about another household''s photo)',
    public.scan_session_note(s1, h1, test.uid(1), test.it(3)) = 'ok'
    and public.scan_session_record(s1, h1, test.uid(1), test.it(3), 'cache', img2, ans));
  perform test.rec('that answer is not kept', (select e->'result' from jsonb_array_elements(public.scan_session_items(s1, h1, test.uid(1))->'items') e where e->>'item' = test.it(3)::text) = 'null'::jsonb);
  perform test.rec('(the photo is read again)',
    public.scan_session_note(s1, h1, test.uid(1), test.it(3)) = 'ok'
    and public.scan_session_record(s1, h1, test.uid(1), test.it(3), 'text', img3, ans2));
  perform test.rec('the newer answer is the one kept: one answer per photo', (select e->'result' from jsonb_array_elements(public.scan_session_items(s1, h1, test.uid(1))->'items') e where e->>'item' = test.it(3)::text) = ans2);
  perform test.rec('(readings settled with an answer over 16 kB, one that is not an object, and one nothing answered)',
    public.scan_session_note(s1, h1, test.uid(1), test.it(4)) = 'ok'
    and public.scan_session_record(s1, h1, test.uid(1), test.it(4), 'model', img1, jsonb_build_object('note', repeat('x', 17000)))
    and public.scan_session_note(s1, h1, test.uid(1), test.it(4)) = 'ok'
    and public.scan_session_record(s1, h1, test.uid(1), test.it(4), 'none', img1, ans)
    and public.scan_session_note(s1, h1, test.uid(1), test.it(5)) = 'ok'
    and public.scan_session_record(s1, h1, test.uid(1), test.it(5), 'model', img1, '[1]'::jsonb));
  perform test.rec('none of those is kept',
    (select e->'result' from jsonb_array_elements(public.scan_session_items(s1, h1, test.uid(1))->'items') e where e->>'item' = test.it(4)::text) = 'null'::jsonb and (select e->'result' from jsonb_array_elements(public.scan_session_items(s1, h1, test.uid(1))->'items') e where e->>'item' = test.it(5)::text) = 'null'::jsonb);
  perform test.rec('nobody else is told: another member, a stranger, the starter under another household, an unknown batch',
    public.scan_session_items(s1, h1, test.uid(2)) = '{"ok":false,"reason":"not_found"}'::jsonb
    and public.scan_session_items(s1, h1, test.uid(3)) = '{"ok":false,"reason":"not_found"}'::jsonb
    and public.scan_session_items(s1, h2, test.uid(3)) = '{"ok":false,"reason":"not_found"}'::jsonb
    and public.scan_session_items(s1, h2, test.uid(1)) = '{"ok":false,"reason":"not_found"}'::jsonb
    and public.scan_session_items(k3, h1, test.uid(1)) = '{"ok":false,"reason":"not_found"}'::jsonb);
  perform test.su();
  perform test.rec('the table refuses an answer without its photo, and one that is too large, whoever writes',
    test.denied(format('update private.scan_session_items set result = %L::jsonb where session_id = %L and item = %L', ans, s1, test.it(6)))
    and test.denied(format('update private.scan_session_items set image_id = %L, result = jsonb_build_object(''n'', repeat(''x'', 17000)) where session_id = %L and item = %L', img1, s1, test.it(6))));
  delete from public.bottle_images where id = img3;
  perform test.as_service();
  perform test.rec('an answer whose photo is gone is no longer handed out',
    (select e->'result' = 'null'::jsonb from jsonb_array_elements(public.scan_session_items(s1, h1, test.uid(1))->'items') e where e->>'item' = test.it(3)::text)
    and (select e->'result' = ans from jsonb_array_elements(public.scan_session_items(s1, h1, test.uid(1))->'items') e where e->>'item' = test.it(2)::text));

  -- ---- completing ----------------------------------------------------------------------------------------------
  perform test.rec('a summary with text in it is refused',
    test.denied(format('select public.scan_session_complete(%L, %L, %L, %L::jsonb)', s1, h1, test.uid(1), '{"winesAdded":"Château Margaux"}'))
    and test.denied(format('select public.scan_session_complete(%L, %L, %L, %L::jsonb)', s1, h1, test.uid(1), '{"wines":["a"]}'))
    and test.denied(format('select public.scan_session_complete(%L, %L, %L, %L::jsonb)', s1, h1, test.uid(1), '{"winesAdded":-1}'))
    and test.denied(format('select public.scan_session_complete(%L, %L, %L, %L::jsonb)', s1, h1, test.uid(1), '{"winesAdded":1.5}'))
    and test.denied(format('select public.scan_session_complete(%L, %L, %L, %L::jsonb)', s1, h1, test.uid(1), '{"winesAdded":9999999}'))
    and test.denied(format('select public.scan_session_complete(%L, %L, %L, %L::jsonb)', s1, h1, test.uid(1), '[1,2]')));
  r := public.scan_session_complete(s1, h1, test.uid(1), sum5);
  perform test.rec('the starter completes the batch and gets the server''s own counts back',
    r = '{"ok":true,"status":"completed","photoCount":30,"readings":40,"modelCalls":8,"cacheHits":2,"textHits":2}'::jsonb);
  perform test.rec('completing clears the answers kept for its photos: nothing is left to recover',
    (select t.r->>'status' = 'completed' and jsonb_array_length(t.r->'items') = 30
            and not exists (select 1 from jsonb_array_elements(t.r->'items') e where e->'result' <> 'null'::jsonb)
       from (select public.scan_session_items(s1, h1, test.uid(1)) as r) t));
  perform test.rec('completing again answers the same and keeps the first summary',
    public.scan_session_complete(s1, h1, test.uid(1), '{"winesAdded":99}') = r);
  perform test.su();
  perform test.rec('(the first summary is what is stored)', (select s.summary = sum5 from private.scan_sessions s where s.id = s1));
  perform test.as_service();
  perform test.rec('a completed batch takes no more photos', public.scan_session_note(s1, h1, test.uid(1), test.it(1)) = 'closed');

  -- ---- one open batch at a time; an old one ends ---------------------------------------------------------------
  perform test.rec('user 2 puts a photo in their batch', public.scan_session_note(s2, h1, test.uid(2), test.it(1)) = 'ok');
  r := public.scan_session_start(h1, test.uid(2), 'open', 0);
  s3 := (r->>'id')::uuid;
  perform test.rec('starting again after a photo gives a new batch', (r->>'ok')::boolean and s3 <> s2 and not (r->>'reused')::boolean);
  perform test.rec('and the old one takes no more photos', public.scan_session_note(s2, h1, test.uid(2), test.it(2)) = 'closed');
  perform test.rec('nor can it be completed any more',
    public.scan_session_complete(s2, h1, test.uid(2), sum5) = '{"ok":false,"reason":"closed"}'::jsonb);
  perform test.rec('the model call of a photo already under way is still counted on it',
    public.scan_session_record(s2, h1, test.uid(2), test.it(1), 'model', img1, ans));
  perform test.rec('but its answer is not kept: that batch is over',
    (select t.r->>'status' = 'expired' and t.r->'items'->0->'result' = 'null'::jsonb
       from (select public.scan_session_items(s2, h1, test.uid(2)) as r) t));
  perform test.su();
  perform test.rec('never two open batches for one person',
    (select count(*) from private.scan_sessions where created_by = test.uid(2) and status = 'open') = 1
    and test.denied(format('insert into private.scan_sessions (household_id, created_by) values (%L, %L)', h1, test.uid(2))));
  update private.scan_sessions set expires_at = now() - interval '1 minute' where id = s3;
  perform test.as_service();
  perform test.rec('a batch past its time takes no more photos', public.scan_session_note(s3, h1, test.uid(2), test.it(1)) = 'expired');
  r := public.scan_session_start(h1, test.uid(2), 'open', 0);
  perform test.rec('and a new start gives a fresh one', (r->>'ok')::boolean and (r->>'id')::uuid <> s3);

  -- someone who left the household
  perform test.su();
  delete from public.household_members where household_id = h1 and user_id = test.uid(2);
  perform test.as_service();
  perform test.rec('someone who left the household can no longer add to the batch they started there',
    public.scan_session_note((r->>'id')::uuid, h1, test.uid(2), test.it(1)) = 'not_found'
    and public.scan_session_start(h1, test.uid(2), 'open', 0)->>'reason' = 'not_member');

  -- ---- policy premium -------------------------------------------------------------------------------------------
  perform test.rec('policy premium, no intro allowance: a free household is refused',
    public.scan_session_start(h2, test.uid(3), 'premium', 0) = '{"ok":false,"reason":"premium_required"}'::jsonb);
  perform test.su();
  perform test.rec('a refusal starts nothing and counts nothing',
    (select count(*) from private.scan_sessions where household_id = h2) = 0
    and (select bulk_batches_started = 0 and plan = 'free' from private.household_scan_plans where household_id = h2));
  perform test.as_service();

  r := public.scan_session_start(h2, test.uid(3), 'premium', 2);
  s1 := (r->>'id')::uuid;
  perform test.rec('with an intro allowance of 2 the first batch starts and is counted',
    (r->>'ok')::boolean and (public.scan_plan_of(h2)->>'batchesStarted')::int = 1);
  perform test.rec('a repeated start before any photo is the same batch and is not counted again',
    (public.scan_session_start(h2, test.uid(3), 'premium', 2)->>'id')::uuid = s1
    and (public.scan_plan_of(h2)->>'batchesStarted')::int = 1);
  perform test.rec('(a photo goes in)', public.scan_session_note(s1, h2, test.uid(3), test.it(1)) = 'ok');
  r := public.scan_session_start(h2, test.uid(3), 'premium', 2);
  s2 := (r->>'id')::uuid;
  perform test.rec('the second batch uses the last of the allowance',
    (r->>'ok')::boolean and s2 <> s1 and (public.scan_plan_of(h2)->>'batchesStarted')::int = 2);
  perform test.rec('(a photo goes in)', public.scan_session_note(s2, h2, test.uid(3), test.it(1)) = 'ok');
  perform test.rec('the third is refused: Premium is needed',
    public.scan_session_start(h2, test.uid(3), 'premium', 2)->>'reason' = 'premium_required');
  perform test.rec('a refused start leaves the batch in progress alone', public.scan_session_note(s2, h2, test.uid(3), test.it(2)) = 'ok');
  r := public.scan_session_start(h2, test.uid(3), 'premium', 3);
  perform test.rec('a larger allowance later lets one more through',
    (r->>'ok')::boolean and (public.scan_plan_of(h2)->>'batchesStarted')::int = 3);

  t := public.scan_plan_set(h2, 'premium');
  perform test.rec('Premium is granted by the service role', t = 'premium' and public.scan_plan_of(h2)->>'plan' = 'premium');
  perform test.rec('an unknown plan or household is refused',
    test.denied(format('select public.scan_plan_set(%L, ''gold'')', h2))
    and test.error_of(format('select public.scan_plan_set(%L, ''premium'')', k3)) like 'P0002:%');
  for i in 1..3 loop
    r := public.scan_session_start(h2, test.uid(3), 'premium', 0);
    perform public.scan_session_note((r->>'id')::uuid, h2, test.uid(3), test.it(1));
  end loop;
  perform test.rec('a Premium household starts batches without any allowance, and they are not counted against it',
    (r->>'ok')::boolean and (public.scan_plan_of(h2)->>'batchesStarted')::int = 3);
  perform test.rec('Premium does not raise the cap: a batch still holds 20 photos',
    (r->>'limit')::int = 20);
  t := public.scan_plan_set(h2, 'free');
  perform test.rec('taking Premium away closes the door again',
    t = 'free'
    and public.scan_session_start(h2, test.uid(3), 'premium', 3)->>'reason' = 'premium_required');

  -- ---- adding bottles exactly once -----------------------------------------------------------------------------
  perform test.as_user(1);
  before := (select count(*) from public.bottles where household_id = h1);
  perform test.rec('a key nobody used is not known', public.bottle_add_lookup(h1, k1) is null);
  r := public.add_bottles_once(h1, k1, hash_a, rows2, placed);
  ids1 := r->'result'->'bottleIds';
  perform test.rec('the first call adds the bottles and says which',
    r->>'status' = 'added' and jsonb_array_length(ids1) = 2
    and (r->'result'->>'unplaced')::int = 2
    and (select count(*) from public.bottles where household_id = h1) = before + 2);
  perform test.rec('in the order asked, with what was asked, stamped as added by the person',
    (select format_ml = 750 and status = 'in_cellar' and added_by = test.uid(1) from public.bottles where id = (ids1->>0)::uuid)
    and (select format_ml = 1500 and purchase_price_cents = 1250 and currency = 'EUR' from public.bottles where id = (ids1->>1)::uuid));
  r := public.add_bottles_once(h1, k1, hash_a, rows2, placed);
  perform test.rec('the same key again adds nothing and answers the same bottles',
    r->>'status' = 'replayed' and r->'result'->'bottleIds' = ids1
    and (select count(*) from public.bottles where household_id = h1) = before + 2);
  perform test.rec('the lookup gives the stored answer too', public.bottle_add_lookup(h1, k1)->'result'->'bottleIds' = ids1);
  r := public.add_bottles_once(h1, k1, hash_b, rows2 || rows2, '{"placed":0,"unplaced":4}');
  perform test.rec('the same key for another request adds nothing, and answers what the first request added',
    r->>'status' = 'mismatch' and r->'result'->'bottleIds' = ids1 and (r->'result'->>'unplaced')::int = 2
    and (select count(*) from public.bottles where household_id = h1) = before + 2);
  perform test.rec('nonsense is refused: no rows, too many rows, a hash that is not one, text in the numbers',
    test.denied(format('select public.add_bottles_once(%L, %L, %L, ''[]''::jsonb, %L::jsonb)', h1, k2, hash_a, placed))
    and test.denied(format('select public.add_bottles_once(%L, %L, %L, %L::jsonb, %L::jsonb)', h1, k2, hash_a,
          (select jsonb_agg(jsonb_build_object('vintage_id', v)) from generate_series(1, 37)), placed))
    and test.denied(format('select public.add_bottles_once(%L, %L, ''abc'', %L::jsonb, %L::jsonb)', h1, k2, rows2, placed))
    and test.denied(format('select public.add_bottles_once(%L, %L, %L, %L::jsonb, ''{"note":"hello"}''::jsonb)', h1, k2, hash_a, rows2)));

  -- a taken spot: the error is the plain unique violation, and the key is not kept
  insert into public.bottles (household_id, vintage_id, location_id, loc_row, loc_col) values (h1, v, rack, 1, 1);
  t := test.error_of(format('select public.add_bottles_once(%L, %L, %L, %L::jsonb, %L::jsonb)', h1, k2, hash_a,
         jsonb_build_array(jsonb_build_object('vintage_id', v, 'location_id', rack, 'loc_row', 1, 'loc_col', 2),
                           jsonb_build_object('vintage_id', v, 'location_id', rack, 'loc_row', 1, 'loc_col', 1)),
         '{"placed":2,"unplaced":0}'));
  perform test.rec('a taken spot surfaces as the unique violation it is', t like '23505:%');
  perform test.rec('and undoes everything: no bottle of that call, and the key is free again',
    (select count(*) from public.bottles where household_id = h1) = before + 3
    and public.bottle_add_lookup(h1, k2) is null);
  r := public.add_bottles_once(h1, k2, hash_a,
         jsonb_build_array(jsonb_build_object('vintage_id', v, 'location_id', rack, 'loc_row', 1, 'loc_col', 2),
                           jsonb_build_object('vintage_id', v, 'location_id', rack, 'loc_row', 1, 'loc_col', 3)),
         '{"placed":2,"unplaced":0}');
  perform test.rec('so the retry with other spots goes through under the same key',
    r->>'status' = 'added'
    and (select loc_row = 1 and loc_col = 2 from public.bottles where id = (r->'result'->'bottleIds'->>0)::uuid)
    and (select loc_row = 1 and loc_col = 3 from public.bottles where id = (r->'result'->'bottleIds'->>1)::uuid));
  perform test.rec('a spot outside the rack is refused as before, and keeps no key',
    test.error_of(format('select public.add_bottles_once(%L, %L, %L, %L::jsonb, %L::jsonb)', h1, k3, hash_a,
      jsonb_build_array(jsonb_build_object('vintage_id', v, 'location_id', rack, 'loc_row', 9, 'loc_col', 1)), placed))
      like '23514:slot_out_of_bounds'
    and public.bottle_add_lookup(h1, k3) is null);

  -- household isolation
  perform test.as_user(3);
  perform test.rec('a stranger cannot add to another household through it',
    test.error_of(format('select public.add_bottles_once(%L, %L, %L, %L::jsonb, %L::jsonb)', h1, k3, hash_a, rows2, placed)) like '42501:%');
  perform test.rec('nor look up its keys', test.error_of(format('select public.bottle_add_lookup(%L, %L)', h1, k1)) like '42501:%');
  perform test.rec('nor add bottles of a vintage they cannot see to their own (row-level security, as before)',
    test.denied(format('select public.add_bottles_once(%L, %L, %L, %L::jsonb, %L::jsonb)', h2, k3, hash_a, rows2, placed))
    and public.bottle_add_lookup(h2, k3) is null);
  perform test.rec('the same key in another household is another key', public.bottle_add_lookup(h2, k1) is null);
  perform test.rec('nor ask which keys of another household are known; in their own, these are not',
    test.error_of(format('select public.bottle_adds_known(%L, %L::uuid[])', h1, array[k1])) like '42501:%'
    and public.bottle_adds_known(h2, array[k1, k2, k3]) = '[]'::jsonb);
  perform test.rec('the helpers behind it check membership themselves',
    test.error_of(format('select private.bottle_add_claim(%L, %L, %L)', h1, k3, hash_a)) like '42501:%'
    and test.error_of(format('select private.bottle_add_store(%L, %L, ''{}''::jsonb)', h1, k1)) like '42501:%');
  perform test.as_user(1);
  perform test.rec('a stored answer cannot be overwritten by its own household either',
    test.denied(format('select private.bottle_add_store(%L, %L, ''{"bottleIds":[]}''::jsonb)', h1, k1)));
  r := public.bottle_adds_known(h1, array[k3, k1, k2]);
  perform test.rec('which of a batch''s keys already have their bottles in: the known ones, each with its stored answer',
    jsonb_typeof(r) = 'array'
    and exists (select 1 from jsonb_array_elements(r) e where e->>'key' = k1::text and e->'result'->'bottleIds' = ids1)
    and not exists (select 1 from jsonb_array_elements(r) e where e->>'key' = k3::text)
    and (select bool_and(e->'result' = public.bottle_add_lookup(h1, (e->>'key')::uuid)->'result') from jsonb_array_elements(r) e));
  perform test.rec('asked for 1 to 30 keys at a time',
    test.denied(format('select public.bottle_adds_known(%L, ''{}''::uuid[])', h1))
    and test.denied(format('select public.bottle_adds_known(%L, null)', h1))
    and test.denied(format('select public.bottle_adds_known(%L, (select array_agg(test.it(g)) from generate_series(1, 31) g))', h1))
    and jsonb_typeof(public.bottle_adds_known(h1, (select array_agg(test.it(g)) from generate_series(1, 30) g))) = 'array');

  -- ---- retention ------------------------------------------------------------------------------------------------
  perform test.su();
  select id into s1 from private.scan_sessions where household_id = h1 and created_by = test.uid(1) and status = 'completed';
  update private.scan_sessions set completed_at = now() - interval '31 days', created_at = now() - interval '32 days',
         expires_at = now() - interval '25 days' where id = s1;                                  -- completed long ago
  update private.scan_sessions set expires_at = now() - interval '31 days' where id = s2;          -- replaced long ago
  insert into private.scan_sessions (household_id, created_by, expires_at)
    values (h1, test.uid(1), now() - interval '1 hour') returning id into s3;                      -- open, time just up
  update private.scan_sessions set photo_count = 1, readings = 1 where id = s3;
  insert into private.scan_session_items (session_id, item, image_id, result) values (s3, test.it(1), img1, ans);  -- with an answer kept
  update private.bottle_add_requests set created_at = now() - interval '31 days' where key = k1;
  -- far older than a device keeps a batch (7 days after it was last touched), and still inside the 30 days
  update private.bottle_add_requests set created_at = now() - interval '29 days' where key = k2;
  n := (select count(*) from private.scan_sessions);
  perform test.as_service();
  r := public.scan_sessions_purge();
  perform test.su();
  perform test.rec('the purge deletes batches 30 days after they ended, and only those',
    (r->>'sessionsDeleted')::int = 2
    and not exists (select 1 from private.scan_sessions where id in (s1, s2))
    and not exists (select 1 from private.scan_session_items where session_id in (s1, s2))
    and (select count(*) from private.scan_sessions) = n - 2);
  perform test.rec('closes an open batch whose time is up, and keeps it for its 30 days',
    (r->>'expired')::int >= 1 and (select status = 'expired' from private.scan_sessions where id = s3));
  perform test.rec('and clears the answer kept for its photo: no reading outlives its batch by more than a day',
    (r->>'answersCleared')::int = 1
    and (select image_id is null and result is null from private.scan_session_items where session_id = s3 and item = test.it(1))
    and not exists (select 1 from private.scan_session_items where result is not null));
  perform test.rec('deletes keys older than 30 days and keeps the newer ones, also one of 29 days',
    (r->>'keysDeleted')::int = 1
    and not exists (select 1 from private.bottle_add_requests where key = k1)
    and exists (select 1 from private.bottle_add_requests where key = k2));
  perform test.rec('the plan and its count stay', (select bulk_batches_started = 3 from private.household_scan_plans where household_id = h2));
  perform test.rec('no bottle was touched by the purge', (select count(*) from public.bottles where household_id = h1) = before + 5);
  perform test.as_user(1);
  r := public.add_bottles_once(h1, k1, hash_a, rows2, placed);
  perform test.rec('after its 30 days a key is new again: the same request adds again', r->>'status' = 'added');
  r := public.add_bottles_once(h1, k2, hash_a, rows2, placed);
  perform test.rec('while a key of 29 days still answers its first add, and adds nothing',
    r->>'status' = 'replayed' and (select count(*) from public.bottles where household_id = h1) = before + 7);

  -- ---- everything goes with the household, and a batch with its starter ---------------------------------------
  perform test.su();
  delete from auth.users where id = test.uid(3);
  perform test.rec('a batch goes with the account of who started it',
    not exists (select 1 from private.scan_sessions where created_by = test.uid(3)));
  delete from public.bottles where household_id = h1;
  delete from public.households where id = h1;
  perform test.rec('plans, batches and keys go with the household',
    not exists (select 1 from private.household_scan_plans where household_id = h1)
    and not exists (select 1 from private.scan_sessions where household_id = h1)
    and not exists (select 1 from private.bottle_add_requests where household_id = h1));

  -- ---- the daily job --------------------------------------------------------------------------------------------
  if to_regclass('cron.job') is not null then
    perform test.rec('the purge is scheduled daily', exists (
      select 1 from cron.job where jobname = 'scan-sessions-purge' and schedule = '17 3 * * *' and active));
  else
    perform test.rec('(pg_cron is not here: the schedule is checked on a real Supabase stack)', true);
  end if;
end $$;
rollback;
