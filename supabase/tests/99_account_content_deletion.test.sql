-- Migration 0085: deleting an account takes the person's own content out of households they share or left (label
-- photos with their files, the notes they wrote, the pictures made from their library photos), claims a household
-- they alone are in before anything of it goes, and refuses new content while it runs. One transaction: now() is the
-- same moment throughout. Races between sessions: scripts/db-account-deletion-concurrency.sh.
begin;
create function test.d_wine(h uuid, name text) returns uuid language plpgsql as $$
declare p uuid; w uuid;
begin
  insert into public.producers (name, country_code, owner_household_id) values ('Domaine ' || name, 'FR', h) returning id into p;
  insert into public.wines (producer_id, name, wine_type, country_code, owner_household_id)
    values (p, name, 'red', 'FR', h) returning id into w;
  return w;
end $$;
create function test.d_vintage(w uuid) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.wine_vintages (wine_id, year) values (w, 2019) returning id into v;
  return v;
end $$;
create function test.d_photo(u uuid, w uuid, path text) returns uuid language plpgsql security definer as $$
declare s uuid;
begin
  insert into public.bottle_photo_submissions
    (user_id, source_wine_id, producer_text, wine_text, wine_type, photo_path, width, height, consent_granted_at, status)
  values (u, w, 'Domaine', 'Wine', 'red', u || '/' || path, 1200, 1600, now(), 'approved')
  returning id into s;
  return s;
end $$;
create function test.d_art(w uuid, name text) returns uuid language plpgsql security definer as $$
declare a uuid;
begin
  insert into public.wine_bottle_art (wine_id, path, content_type, width, height)
  values (w, w || '/' || name || '.png', 'image/png', 600, 1600) returning id into a;
  return a;
end $$;
create function test.d_steps(u uuid, lim int) returns int language plpgsql as $$
declare r jsonb; n int := 0;
begin
  loop
    r := public.account_deletion_step(u, lim);
    n := n + 1;
    exit when (r ->> 'done')::boolean or n > 200;
  end loop;
  return n;
end $$;
grant execute on function test.d_wine(uuid, text), test.d_vintage(uuid), test.d_photo(uuid, uuid, text),
  test.d_art(uuid, text), test.d_steps(uuid, int) to public;

do $$
declare
  h1 uuid; h2 uuid; h4 uuid; h6 uuid; code1 text; code2 text; code4 text; code6 text;
  w1 uuid; v1 uuid; wa uuid; wb uuid; w2 uuid; v2 uuid; w4 uuid; v4 uuid;
  b1 uuid; b2 uuid; b3 uuid; b4 uuid; b5 uuid; b6 uuid; b7 uuid; b8 uuid; bg uuid; br uuid; bo uuid;
  i1 uuid; i2 uuid; i3 uuid; i4 uuid; i5 uuid;
  wish1 uuid; wish2 uuid; wish3 uuid; wish4 uuid; wish5 uuid;
  s1 uuid; s2 uuid; s3 uuid; s4 uuid; a0 uuid; a1 uuid; a2 uuid; a3 uuid;
  r jsonb; got text[]; n int; wc uuid; wt uuid; ap uuid; sp uuid;
begin
  perform test.mk_users(4);
  -- user 2 makes Shared and user 1 joins it; user 1 alone in Mine; user 3 makes Left, which user 1 joined and left
  perform test.as_user(2); h1 := public.create_household('Shared'); code1 := public.create_invite(h1);
  perform test.as_user(1); perform public.join_household(code1);
  h2 := public.create_household('Mine'); code2 := public.create_invite(h2);
  perform test.as_user(3); h4 := public.create_household('Left'); code4 := public.create_invite(h4);
  perform test.as_user(1); perform public.join_household(code4);

  perform test.as_user(2);
  w1 := test.d_wine(h1, 'Shared'); v1 := test.d_vintage(w1);
  wa := test.d_wine(h1, 'Extra'); wb := test.d_wine(h1, 'Target');
  perform test.as_user(1); w2 := test.d_wine(h2, 'Mine'); v2 := test.d_vintage(w2);
  perform test.as_user(3); w4 := test.d_wine(h4, 'Left'); v4 := test.d_vintage(w4);

  -- ---- who wrote a note ---------------------------------------------------------------------------------------
  perform test.as_user(2);
  insert into public.bottles (household_id, vintage_id, notes) values (h1, v1, 'from two') returning id into b1;
  insert into public.bottles (household_id, vintage_id) values (h1, v1) returning id into b2;
  perform test.rec('a new note is its writer''s', (select notes_by from public.bottles where id = b1) = test.uid(2));
  perform test.rec('no note, no author', (select notes_by from public.bottles where id = b2) is null);
  perform test.as_user(1);
  update public.bottles set notes = 'from one, on two''s bottle' where id = b2;
  perform test.rec('a note written on someone else''s bottle is the writer''s', (select notes_by from public.bottles where id = b2) = test.uid(1));
  insert into public.bottles (household_id, vintage_id, notes) values (h1, v1, 'mine') returning id into b3;
  update public.bottles set purchased_from = 'Shop' where id = b1;
  perform test.rec('changing something else keeps the note''s author', (select notes_by from public.bottles where id = b1) = test.uid(2));
  perform test.rec('nobody can write the author themselves', test.denied(format('update public.bottles set notes_by = %L where id = %L', test.uid(1), b1))
    and test.denied(format('insert into public.bottles (household_id, vintage_id, notes, notes_by) values (%L, %L, ''x'', %L)', h1, v1, test.uid(2))));
  update public.bottles set notes = 'mine, fixed' where id = b3;
  perform test.rec('a note changed by its writer alone stays theirs', (select notes_by from public.bottles where id = b3) = test.uid(1));
  perform test.as_user(2);
  update public.bottles set notes = 'two rewrote it' where id = b3;
  perform test.rec('a note someone else also wrote in has no single author any more', (select notes_by from public.bottles where id = b3) is null);
  perform test.as_user(1);
  update public.bottles set notes = 'one fixed a typo' where id = b3;
  perform test.rec('...and stays so, also when its first writer changes it again', (select notes_by from public.bottles where id = b3) is null);
  perform test.as_user(2);
  insert into public.bottles (household_id, vintage_id, notes) values (h1, v1, 'two first') returning id into b8;
  update public.bottles set notes = '' where id = b8;
  perform test.as_user(1);
  update public.bottles set notes = 'one starts afresh' where id = b8;
  perform test.rec('a note emptied and then written anew is its new writer''s', (select notes_by from public.bottles where id = b8) = test.uid(1));
  perform test.as_user(2);
  insert into public.bottles (household_id, vintage_id, notes) values (h1, v1, 'by two') returning id into b6;
  perform test.as_service();
  update public.bottles set notes = 'by the server' where id = b6;
  perform test.rec('the server changing a note without naming a writer: nobody known', (select notes_by from public.bottles where id = b6) is null);
  update public.bottles set notes_by = test.uid(2) where id = b6;
  perform test.rec('...the service role may name one', (select notes_by from public.bottles where id = b6) = test.uid(2));
  update public.bottles set notes = '  ' where id = b6;
  perform test.rec('a blank note has no author', (select notes_by from public.bottles where id = b6) is null);
  insert into public.bottles (household_id, vintage_id, notes) values (h1, v1, 'from before') returning id into b7;
  perform test.rec('a note nobody is known to have written has no author', (select notes_by from public.bottles where id = b7) is null);
  perform test.as_user(1);
  update public.bottles set notes = 'from before, fixed by one' where id = b7;
  perform test.rec('...and touching it does not make it the toucher''s', (select notes_by from public.bottles where id = b7) is null);
  -- on delete set null runs in whatever session deletes the person: a null author is taken also while someone is signed in
  perform test.as_user(2);
  execute 'reset role';
  update public.bottles set notes_by = null where id = b1;
  perform test.rec('an author set to null is taken in any session', (select notes_by from public.bottles where id = b1) is null);
  perform test.as_service();
  update public.bottles set notes_by = test.uid(2) where id = b1;

  perform test.as_user(1);
  insert into public.wishlist_items (household_id, wine_id, note) values (h1, w1, 'want') returning id into wish1;
  perform test.as_user(2);
  insert into public.wishlist_items (household_id, wine_id) values (h1, wa) returning id into wish2;
  insert into public.wishlist_items (household_id, wine_id, year, note) values (h1, wb, 2018, 'two keeps') returning id into wish3;
  insert into public.wishlist_items (household_id, wine_id, year, note) values (h1, w1, 2020, 'two too') returning id into wish4;
  insert into public.wishlist_items (household_id, wine_id, year, note) values (h1, w1, 2021, 'two first') returning id into wish5;
  perform test.as_user(1);
  update public.wishlist_items set note = 'one wrote on two''s wish' where id = wish2;
  update public.wishlist_items set note = 'one changed two''s words' where id = wish5;
  perform test.rec('wishes: a note is its writer''s too, while nobody else wrote in it',
    (select note_by from public.wishlist_items where id = wish1) = test.uid(1)
    and (select note_by from public.wishlist_items where id = wish2) = test.uid(1)
    and (select note_by from public.wishlist_items where id = wish3) = test.uid(2)
    and (select note_by from public.wishlist_items where id = wish5) is null);
  -- merging two wines copies the wish, with who wrote its note (not the person merging, nor the one who added it)
  perform test.as_service();
  perform public.merge_wines_as_user(test.uid(2), wa, wb);
  perform test.su();
  perform test.rec('a wish merged onto another wine keeps who wrote its note',
    (select note_by from public.wishlist_items where household_id = h1 and wine_id = wb and note like 'one wrote%') = test.uid(1));
  select id into wish2 from public.wishlist_items where household_id = h1 and wine_id = wb and note like 'one wrote%';

  -- ---- existing notes: no author, anywhere (nothing proves who wrote them; scripts/db-account-deletion-upgrade.sh) ----
  perform test.rec('no guess at who wrote a note from before: the function that guessed is not there',
    to_regprocedure('private.only_member_ever(uuid)') is null);

  -- ---- label photos -----------------------------------------------------------------------------------------------
  perform test.as_user(1);
  insert into public.bottle_images (household_id, side, original_path, web_path, texture_path)
    values (h1, 'front', h1 || '/u1/a.jpg', h1 || '/u1/a-web.jpg', h1 || '/u1/a-tex.png') returning id into i1;
  update public.bottles set front_image_id = i1 where id = b1;
  insert into public.bottle_images (household_id, side, original_path) values (h4, 'back', h4 || '/u1/c.jpg') returning id into i4;
  insert into public.bottle_images (household_id, side, original_path) values (h2, 'front', h2 || '/u1/d.jpg') returning id into i5;
  insert into public.bottles (household_id, vintage_id, front_image_id, notes) values (h2, v2, i5, 'alone') returning id into b5;
  perform test.as_user(2);
  -- a photo of user 2's that names one of user 1's files as its thumbnail: that file must stay
  insert into public.bottle_images (household_id, side, original_path, web_path) values (h1, 'back', h1 || '/u2/b.jpg', h1 || '/u1/a-web.jpg') returning id into i2;
  perform test.as_user(3);
  insert into public.bottle_images (household_id, side, original_path) values (h4, 'front', h4 || '/u3/e.jpg') returning id into i3;
  insert into public.bottles (household_id, vintage_id, front_image_id, back_image_id) values (h4, v4, i3, i4) returning id into b4;
  perform test.as_user(1);
  delete from public.household_members where household_id = h4 and user_id = test.uid(1);   -- user 1 leaves Left

  -- ---- pictures made from library photos ---------------------------------------------------------------------------
  perform test.su();
  s1 := test.d_photo(test.uid(1), w1, 's1.jpg'); s2 := test.d_photo(test.uid(1), w1, 's2.jpg');
  s3 := test.d_photo(test.uid(3), w1, 's3.jpg'); s4 := test.d_photo(test.uid(3), w1, 's4.jpg');
  a0 := test.d_art(w1, 'a0'); a1 := test.d_art(w1, 'a1'); a2 := test.d_art(w1, 'a2'); a3 := test.d_art(w1, 'a3');
  update public.bottle_photo_submissions set art_id = a0, status = 'used' where id = s1;
  update public.bottle_photo_submissions set art_id = a1 where id = s1;                -- moved on to a later picture
  update public.bottle_photo_submissions set art_id = a2, status = 'used' where id in (s2, s3);   -- mixed
  update public.bottle_photo_submissions set art_id = a3, status = 'used' where id = s4;          -- user 3's alone
  perform test.rec('every picture a photo was used for is remembered, also after it moved on',
    (select count(*) from private.bottle_art_sources where submission_id = s1) = 2);
  delete from public.bottle_photo_submissions where id = s1;   -- withdrawn: the pictures made from it are still known
  perform test.rec('...and after it was withdrawn', (select count(*) from private.bottle_art_sources where user_id = test.uid(1)) = 3);

  -- ---- who may call ----------------------------------------------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('a signed-in person cannot run a deletion step', test.denied(format('select public.account_deletion_step(%L)', test.uid(1))));
  perform test.rec('...nor the last check, nor take or cross off files',
    test.denied(format('select public.account_deletion_ready(%L)', test.uid(1)))
    and test.denied(format('select public.account_files_take(%L)', test.uid(1)))
    and test.denied(format('select public.account_files_done(%L, ''{}'')', test.uid(1))));
  perform test.rec('...nor read the deletion''s tables', test.denied('select 1 from private.storage_deletions')
    and test.denied('select 1 from private.account_deletions') and test.denied('select 1 from private.bottle_art_sources'));
  perform test.as_anon();
  perform test.rec('nor can a visitor', test.denied(format('select public.account_deletion_step(%L)', test.uid(1))));
  perform test.as_service();
  perform test.rec('the service role reaches the tables only through the functions',
    test.denied('select 1 from private.storage_deletions') and test.denied('select 1 from private.household_closures'));
  perform test.rec('a deletion for nobody is refused', test.denied('select public.account_deletion_step(null)')
    and test.denied('select public.account_deletion_step(''00000000-0000-0000-0000-000000000000'')'));
  r := public.account_deletion_ready(test.uid(1));
  perform test.rec('no step yet: not ready, not started', r = jsonb_build_object('ready', false, 'started', false));

  -- ---- the first step claims the household only user 1 is in --------------------------------------------------------
  r := public.account_deletion_step(test.uid(1), 2);
  perform test.rec('the first step claims the household only they are in, and nothing else yet',
    r = jsonb_build_object('done', false, 'claimed', 1)
    and exists (select 1 from public.bottle_images where id = i5) and exists (select 1 from public.households where id = h2));
  perform test.su();
  perform test.rec('...only that one', (select array_agg(household_id) from private.household_closures) = array[h2]);
  perform test.as_user(4);
  perform test.rec('nobody joins a claimed household: its code answers as an unknown one', public.join_household(code2) is null);
  perform test.su();
  perform test.rec('...so it stays theirs alone', (select count(*) from public.household_members where household_id = h2) = 1);
  perform test.rec('...and the attempt still counts against the rate limit',
    (select count(*) from private.rate_events where user_id = test.uid(4) and bucket = 'join_household') = 1);
  perform test.rec('the backstop: a member added any other way is refused too',
    test.denied(format('insert into public.household_members (household_id, user_id, role) values (%L, %L, ''member'')', h2, test.uid(4))));
  perform test.as_user(1);
  perform test.rec('a person whose deletion runs joins nothing', test.denied(format('select public.join_household(%L)', code1)));

  -- ---- nothing new of theirs while it runs -------------------------------------------------------------------------
  perform test.as_user(1);
  perform test.rec('no new label photo', test.denied(format('insert into public.bottle_images (household_id, side, original_path) values (%L, ''front'', %L)', h1, h1 || '/u1/new.jpg')));
  perform test.rec('no new note, on anyone''s bottle or wish',
    test.denied(format('update public.bottles set notes = ''late'' where id = %L', b1))
    and test.denied(format('insert into public.wishlist_items (household_id, wine_id, year, note) values (%L, %L, 2001, ''late'')', h1, w1)));
  perform test.rec('...nor new words in someone else''s note', test.denied(format('update public.bottles set notes = ''late'' where id = %L', b7)));
  perform test.rec('no new household, and no invite', test.denied('select public.create_household(''Late'')')
    and test.denied(format('select public.create_invite(%L)', h2)));
  perform test.su();
  perform test.rec('no new library photo', test.denied(format('select test.d_photo(%L, %L, ''late.jpg'')', test.uid(1), w1)));
  perform test.as_user(2);
  insert into public.bottles (household_id, vintage_id, notes) values (h1, v1, 'two goes on') returning id into b6;
  perform test.rec('the others go on as before', (select notes_by from public.bottles where id = b6) = test.uid(2));
  -- a deletion given up: after 15 minutes without a step the person may add things again
  perform test.su();
  update private.account_deletions set seen_at = clock_timestamp() - interval '16 minutes' where user_id = test.uid(1);
  perform test.as_user(1);
  perform test.rec('a deletion given up refuses nothing any more',
    test.affected(format('update public.bottles set notes = ''from one, again'' where id = %L', b2)) = 1
    and test.val(format('select notes_by from public.bottles where id = %L', b2)) = test.uid(1)::text);

  -- bottles user 1 added to the shared household and then gave away or removed, and one of user 2's that user 1 opened
  insert into public.bottles (household_id, vintage_id) values (h1, v1) returning id into bg;
  insert into public.bottles (household_id, vintage_id) values (h1, v1) returning id into br;
  update public.bottles set status = 'gifted' where id = bg;
  update public.bottles set status = 'removed' where id = br;
  perform test.as_user(2);
  insert into public.bottles (household_id, vintage_id) values (h1, v1) returning id into bo;
  perform test.as_user(1);
  update public.bottles set status = 'opened' where id = bo;
  perform test.rec('(who added and who opened them is known)',
    (select count(*) from public.bottles where id in (bg, br) and added_by = test.uid(1)) = 2
    and (select opened_by from public.bottles where id = bo) = test.uid(1));

  -- ---- the steps, in small batches ------------------------------------------------------------------------------------
  -- when the others' bottles and wishes last changed, set far back (the trigger that sets it held off for that)
  perform test.su();
  execute 'alter table public.bottles disable trigger bottles_updated';
  execute 'alter table public.wishlist_items disable trigger wishlist_items_updated';
  update public.bottles set updated_at = '2020-01-01T00:00:00Z' where id in (b1, b2, b4);
  update public.wishlist_items set updated_at = '2020-01-01T00:00:00Z' where id in (wish1, wish2);
  execute 'alter table public.bottles enable trigger bottles_updated';
  execute 'alter table public.wishlist_items enable trigger wishlist_items_updated';
  perform test.as_service();
  n := test.d_steps(test.uid(1), 1);
  perform test.rec('it finishes, one row at a time, in a bounded number of steps (the lease that lapsed is taken up again)', n between 5 and 40);
  perform test.as_user(1);
  perform test.rec('...and from the next step on it refuses their new content again',
    test.denied(format('insert into public.bottle_images (household_id, side, original_path) values (%L, ''front'', %L)', h1, h1 || '/u1/new2.jpg')));
  perform test.su();
  perform test.rec('the household only they were in is gone, with its bottles', not exists (select 1 from public.households where id = h2)
    and not exists (select 1 from public.bottles where id = b5));
  perform test.rec('the households they share or left stay', exists (select 1 from public.households where id = h1)
    and exists (select 1 from public.households where id = h4));
  perform test.rec('their label photos are gone, also in the household they left', not exists (select 1 from public.bottle_images where id in (i1, i4, i5)));
  perform test.rec('...the bottles stay, with the drawn bottle instead',
    (select front_image_id from public.bottles where id = b1) is null and (select back_image_id from public.bottles where id = b4) is null
    and (select front_image_id from public.bottles where id = b4) = i3);
  perform test.rec('the others'' photos stay', exists (select 1 from public.bottle_images where id = i2)
    and exists (select 1 from public.bottle_images where id = i3));
  perform test.rec('their notes are gone, also on others'' bottles and wishes',
    (select notes from public.bottles where id = b2) is null
    and (select note from public.wishlist_items where id = wish1) is null
    and (select note from public.wishlist_items where id = wish2) is null);
  perform test.rec('...also one they emptied and wrote anew', (select notes from public.bottles where id = b8) is null);
  perform test.rec('...never a note someone else wrote, also on a bottle they added, nor one several people wrote in',
    (select notes from public.bottles where id = b1) = 'from two'
    and (select notes from public.bottles where id = b3) = 'one fixed a typo'
    and (select notes from public.bottles where id = b7) = 'from before, fixed by one'
    and (select note from public.wishlist_items where id = wish3) = 'two keeps'
    and (select note from public.wishlist_items where id = wish4) = 'two too'
    and (select note from public.wishlist_items where id = wish5) = 'one changed two''s words');
  perform test.rec('when the others'' bottles and wishes last changed stays as it was',
    (select count(*) from public.bottles where id in (b1, b2, b4) and updated_at = '2020-01-01T00:00:00Z') = 3
    and (select count(*) from public.wishlist_items where id in (wish1, wish2) and updated_at = '2020-01-01T00:00:00Z') = 2);
  perform test.as_user(2);
  perform set_config('cellr.keep_updated_at', 'on', true);
  update public.bottles set purchased_from = 'Another shop' where id = b1;
  perform set_config('cellr.keep_updated_at', '', true);
  perform test.su();
  perform test.rec('...and a client cannot use that to hold back its own change', (select updated_at from public.bottles where id = b1) > '2020-01-01T00:00:00Z');
  perform test.rec('...and the bottles and wishes themselves stay', exists (select 1 from public.bottles where id = b2)
    and exists (select 1 from public.wishlist_items where id = wish1));
  perform test.rec('the pictures made from their photos are gone, also the earlier one and the mixed one',
    not exists (select 1 from public.wine_bottle_art where id in (a0, a1, a2)));
  perform test.rec('...a picture made only from others'' photos stays', exists (select 1 from public.wine_bottle_art where id = a3));
  perform test.rec('...the other contributor''s photo goes back to the admin, approved, to be used again',
    (select status || '|' || coalesce(art_id::text, '-') from public.bottle_photo_submissions where id = s3) = 'approved|-'
    and (select status from public.bottle_photo_submissions where id = s4) = 'used');
  perform test.rec('...and each picture''s file is on the pictures'' clean-up list',
    (select count(*) from public.bottle_art_orphans where path in (w1 || '/a0.png', w1 || '/a1.png', w1 || '/a2.png')) = 3
    and not exists (select 1 from public.bottle_art_orphans where path = w1 || '/a3.png'));
  perform test.rec('their files are listed, a file another row still names is not',
    (select array_agg(path order by path) from private.storage_deletions where user_id = test.uid(1))
      = (select array_agg(p order by p) from unnest(array[h1 || '/u1/a.jpg', h1 || '/u1/a-tex.png', h2 || '/u1/d.jpg', h4 || '/u1/c.jpg']) p));
  perform test.as_service();
  r := public.account_deletion_step(test.uid(1));
  perform test.rec('another step after the end: done, nothing more', r = jsonb_build_object('done', true));

  -- ---- the files, and the last check ----------------------------------------------------------------------------------
  r := public.account_deletion_ready(test.uid(1));
  perform test.rec('not ready while files are still to remove', not (r ->> 'ready')::boolean and (r -> 'left' ->> 'files')::int = 4
    and (r -> 'left' ->> 'photos')::int = 0 and (r -> 'left' ->> 'notes')::int = 0 and (r -> 'left' ->> 'households')::int = 0);
  perform test.as_user(2);
  perform test.rec('nobody names a file on the clean-up list again (the server may be removing it), new or changed',
    test.error_of(format('insert into public.bottle_images (household_id, side, original_path) values (%L, ''front'', %L)', h1, h1 || '/u1/a.jpg'))
      like '%file_being_removed%'
    and test.error_of(format('update public.bottle_images set texture_path = %L where id = %L', h1 || '/u1/a-tex.png', i2))
      like '%file_being_removed%');
  perform test.rec('...a file of its own, new, is fine',
    test.affected(format('update public.bottle_images set texture_path = %L where id = %L', h1 || '/u2/b-tex.png', i2)) = 1);
  -- a row naming a listed file anyway (written past that guard, as a restore could): it is kept, its entry crossed off
  perform test.su();
  execute 'alter table public.bottle_images disable trigger bottle_images_listed_path';
  insert into public.bottle_images (household_id, side, original_path, created_by) values (h1, 'front', h1 || '/u1/a.jpg', test.uid(2));
  execute 'alter table public.bottle_images enable trigger bottle_images_listed_path';
  perform test.as_service();
  got := public.account_files_take(test.uid(1), 2);
  perform test.rec('files are taken in bounded batches, never one a row names', cardinality(got) = 2 and not (h1 || '/u1/a.jpg' = any (got)));
  perform test.rec('...a taken file is crossed off only when the server says it is removed', public.account_files_done(test.uid(1), got) = 2);
  got := public.account_files_take(test.uid(1), 2);
  perform test.rec('the last one', cardinality(got) = 1);
  perform test.rec('...crossed off once', public.account_files_done(test.uid(1), got) = 1 and public.account_files_done(test.uid(1), got) = 0);
  perform test.rec('nothing more to take', public.account_files_take(test.uid(1)) = '{}');
  r := public.account_deletion_ready(test.uid(1));
  perform test.rec('ready: nothing of theirs is left', (r ->> 'ready')::boolean and r -> 'stuck' = '[]'::jsonb);
  perform test.su();
  perform test.rec('the file named again is still there, as a row', exists (select 1 from public.bottle_images where original_path = h1 || '/u1/a.jpg'));

  -- ---- a household that would be left without an owner -----------------------------------------------------------------
  perform test.as_user(4); h6 := public.create_household('Busy'); code6 := public.create_invite(h6);
  perform test.as_user(3); perform public.join_household(code6);
  perform test.as_service();
  perform test.d_steps(test.uid(4), 50);
  r := public.account_deletion_ready(test.uid(4));
  perform test.rec('the only owner of a household with others in it: not ready, and it is named',
    not (r ->> 'ready')::boolean and r -> 'stuck' = jsonb_build_array(h6));
  perform test.su();
  perform test.rec('...and that household was not touched', exists (select 1 from public.households where id = h6)
    and (select count(*) from public.household_members where household_id = h6) = 2);

  -- ---- copies and pictures of a person whose deletion runs ---------------------------------------------------------------
  -- user 2 wrote a wish's note on a wine of the shared household, then their deletion starts; merging that wine copies
  -- the wish without the note (the deletion takes the original)
  perform test.as_user(2);
  wc := test.d_wine(h1, 'Copied'); wt := test.d_wine(h1, 'Copied into');
  insert into public.wishlist_items (household_id, wine_id, year, note) values (h1, wc, 2015, 'two''s last wish');
  perform test.su();
  insert into private.account_deletions (user_id) values (test.uid(2));
  -- the merge is user 1's (since 0089 a person whose own deletion runs cannot merge): user 1's deletion, begun above,
  -- is let lapse for this one merge and taken up again after it
  update private.account_deletions set seen_at = clock_timestamp() - interval '1 hour' where user_id = test.uid(1);
  perform test.as_service();
  perform public.merge_wines_as_user(test.uid(1), wc, wt);
  perform test.su();
  update private.account_deletions set seen_at = clock_timestamp() where user_id = test.uid(1);
  perform test.rec('a wish copied while its note''s writer is being deleted: the copy has no note, nobody''s words carried on',
    (select note is null and note_by is null from public.wishlist_items where wine_id = wt and year = 2015)
    and not exists (select 1 from public.wishlist_items where note = 'two''s last wish'));
  -- a picture from user 3's library photo: refused while user 3's deletion runs, and a photo that is not there refuses
  -- the whole publishing
  perform test.as_user(2);
  wc := test.d_wine(h1, 'Pictured');
  perform test.su();
  delete from private.account_deletions where user_id = test.uid(2);
  sp := test.d_photo(test.uid(3), wc, 'sp.jpg'); ap := test.d_art(wc, 'ap');
  insert into private.account_deletions (user_id) values (test.uid(3))
  on conflict (user_id) do update set seen_at = clock_timestamp();
  perform test.as_service();
  perform test.rec('no picture is published from a photo whose contributor''s deletion runs',
    test.error_of(format('select public.admin_publish_bottle_art(%L, array[%L]::uuid[], %L)', ap, sp, test.uid(2))) like '%bad_source%');
  perform test.rec('...nor with a photo that is not there (nothing changes)',
    test.error_of(format('select public.admin_publish_bottle_art(%L, array[%L, %L]::uuid[], %L)', ap, sp, gen_random_uuid(), test.uid(2))) like '%bad_source%');
  perform test.su();
  perform test.rec('...the picture is not published, and the photo not used',
    (select published_at is null from public.wine_bottle_art where id = ap)
    and (select status || '|' || coalesce(art_id::text, '-') from public.bottle_photo_submissions where id = sp) = 'approved|-'
    and not exists (select 1 from private.bottle_art_sources where art_id = ap));
  delete from private.account_deletions where user_id = test.uid(3);
  perform test.as_service();
  perform test.rec('once that deletion is given up the same picture is published, from its photo',
    public.admin_publish_bottle_art(ap, array[sp, sp], test.uid(2)));
  perform test.su();
  perform test.rec('...the photo used and the picture''s source known',
    (select published_at is not null from public.wine_bottle_art where id = ap)
    and (select art_id from public.bottle_photo_submissions where id = sp) = ap
    and exists (select 1 from private.bottle_art_sources where art_id = ap and user_id = test.uid(3)));

  -- ---- a claim left behind is taken over --------------------------------------------------------------------------------
  -- user 3 claimed Left once (a deletion given up), and is no longer in it; user 4 is now alone in it and deletes
  perform test.su();
  update private.account_deletions set seen_at = clock_timestamp() - interval '1 hour' where user_id = test.uid(4);
  insert into private.account_deletions (user_id, seen_at) values (test.uid(3), clock_timestamp() - interval '1 hour')
  on conflict (user_id) do update set seen_at = excluded.seen_at;
  insert into private.household_closures (household_id, user_id) values (h4, test.uid(3));
  insert into public.household_members (household_id, user_id, role) values (h4, test.uid(4), 'owner');
  delete from public.household_members where household_id = h4 and user_id = test.uid(3);
  perform test.as_service();
  perform test.d_steps(test.uid(4), 50);
  perform test.su();
  perform test.rec('a claim left behind by someone no longer in the household is taken over, and the household goes',
    not exists (select 1 from public.households where id = h4));

  -- ---- the sign-in itself, at the end, through every new trigger ----------------------------------------------------------
  -- when the bottles and wishes user 1 added or opened last changed, set far back (the trigger that sets it held off)
  perform test.su();
  execute 'alter table public.bottles disable trigger bottles_updated';
  execute 'alter table public.wishlist_items disable trigger wishlist_items_updated';
  update public.bottles set updated_at = '2020-01-01T00:00:00Z' where id in (bg, br, bo, b1);
  update public.wishlist_items set updated_at = '2020-01-01T00:00:00Z' where id = wish1;
  execute 'alter table public.bottles enable trigger bottles_updated';
  execute 'alter table public.wishlist_items enable trigger wishlist_items_updated';
  perform test.as_user(2);
  execute 'reset role';   -- someone else signed in, in the session that deletes the person
  delete from auth.users where id = test.uid(1);
  perform test.su();
  perform test.rec('the person''s sign-in can then be deleted; the households they shared stay',
    not exists (select 1 from auth.users where id = test.uid(1)) and exists (select 1 from public.households where id = h1)
    and not exists (select 1 from private.account_deletions where user_id = test.uid(1)));
  perform test.rec('...who added the gifted and removed bottles and the wish, and who opened the other''s bottle, is nobody now',
    (select count(*) from public.bottles where id in (bg, br) and added_by is null) = 2
    and (select opened_by from public.bottles where id = bo) is null
    and (select added_by from public.wishlist_items where id = wish1) is null);
  perform test.rec('...and when they last changed stays as it was: the day they left is not the day of the deletion',
    (select count(*) from public.bottles where id in (bg, br, bo) and updated_at = '2020-01-01T00:00:00Z') = 3
    and (select updated_at from public.wishlist_items where id = wish1) = '2020-01-01T00:00:00Z');
  perform test.as_user(2);
  update public.bottles set purchased_from = 'A third shop' where id = br;
  perform test.su();
  perform test.rec('a normal edit still moves when it last changed', (select updated_at from public.bottles where id = br) > '2020-01-01T00:00:00Z');
  update public.bottles set notes_by = null, purchased_from = 'Elsewhere' where id = b1;
  perform test.rec('...also one that clears a person together with something else',
    (select updated_at from public.bottles where id = b1) > '2020-01-01T00:00:00Z');
  update public.bottles set updated_at = '2020-01-01T00:00:00Z' where id = bo;
  perform test.rec('...and one that changes nothing but when it last changed', (select updated_at from public.bottles where id = bo) > '2020-01-01T00:00:00Z');
end $$;
rollback;
