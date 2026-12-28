-- Migration 0089: a profile photo cannot be put on a profile while its owner's account deletion runs, the deletion
-- takes the photo off the profile and lists its file (waiting for an assignment under way), every fresh upload is
-- reserved before it is stored (refused while a deletion runs, waited for by its last check, for 10 minutes at most),
-- and a photo replaced or taken off is listed; merging two wines both wished for the same year never drops a wish's
-- note unseen. One transaction. Races between sessions: scripts/db-avatar-and-merge-concurrency.sh.
begin;
create function test.m_wine(h uuid, name text) returns uuid language plpgsql as $$
declare p uuid; w uuid;
begin
  insert into public.producers (name, country_code, owner_household_id) values ('Domaine ' || name, 'FR', h) returning id into p;
  insert into public.wines (producer_id, name, wine_type, country_code, owner_household_id)
    values (p, name, 'red', 'FR', h) returning id into w;
  return w;
end $$;
create function test.m_photo(n int) returns text language sql volatile as
  $$ select test.uid(n)::text || '/' || gen_random_uuid()::text || '.jpg' $$;
grant execute on function test.m_wine(uuid, text), test.m_photo(int) to public;

do $$
declare
  p1 text; p2 text; p3 text; got text[]; r jsonb; e text; n int;
  h uuid; code text; a uuid; b uuid; va uuid; bt uuid; q1 text; q2 text; q3 text; fn regprocedure;
begin
  perform test.mk_users(6);

  -- ---- who may call the new functions ------------------------------------------------------------------------
  -- each one, per role: the server may, a signed-in session and a visitor may not
  perform test.su();
  foreach fn in array array['public.account_avatar_take(uuid)', 'public.account_avatar_done(uuid, text[])',
                            'public.avatar_file_reserve(uuid, text)', 'public.avatar_files_listed(uuid)']::regprocedure[] loop
    perform test.rec(fn::text || ': the server may call it',
      has_function_privilege('service_role', fn, 'execute'));
    perform test.rec(fn::text || ': a signed-in session may not',
      not has_function_privilege('authenticated', fn, 'execute'));
    perform test.rec(fn::text || ': a visitor may not',
      not has_function_privilege('anon', fn, 'execute'));
  end loop;
  perform test.rec('the three trigger functions are no one''s to call',
    not has_function_privilege('service_role', 'private.list_replaced_avatar()', 'execute')
    and not has_function_privilege('authenticated', 'private.list_replaced_avatar()', 'execute')
    and not has_function_privilege('service_role', 'private.refuse_avatar_while_deleting()', 'execute')
    and not has_function_privilege('service_role', 'private.resolve_avatar_reservation()', 'execute')
    and not has_function_privilege('authenticated', 'private.resolve_avatar_reservation()', 'execute'));
  perform test.rec('the reservation runs as its owner with a pinned search path',
    (select prosecdef and proconfig = array['search_path=""', 'lock_timeout=5s'] from pg_proc
      where oid = 'public.avatar_file_reserve(uuid, text)'::regprocedure));
  -- and a call is refused for its rights (42501), not for its arguments
  perform test.as_user(3);
  perform test.rec('a session that takes a profile photo for a deletion is refused: 42501',
    test.error_of(format('select public.account_avatar_take(%L)', test.uid(3))) like '42501:%');
  perform test.rec('...that lists what is listed for me: 42501',
    test.error_of(format('select public.avatar_files_listed(%L)', test.uid(3))) like '42501:%');
  perform test.as_anon();
  perform test.rec('a visitor: 42501 too',
    test.error_of(format('select public.account_avatar_take(%L)', test.uid(3))) like '42501:%');

  -- ---- a new photo while the deletion runs ---------------------------------------------------------------------
  -- user 3 (in no household) has a photo; their deletion starts
  p1 := test.m_photo(3); p2 := test.m_photo(3);
  perform test.as_user(3);
  perform test.rec('before any deletion a photo goes on my profile',
    test.affected(format('update public.profiles set avatar_path = %L where id = %L', p1, test.uid(3))) = 1);
  perform test.su();
  insert into private.account_deletions (user_id) values (test.uid(3));
  perform test.as_user(3);
  perform test.rec('while my deletion runs, a new photo is refused',
    test.error_of(format('update public.profiles set avatar_path = %L where id = %L', p2, test.uid(3))) = 'P0001:account_deleting');
  perform test.rec('...and the photo I had stays named', (select avatar_path from public.profiles where id = test.uid(3)) = p1);
  perform test.rec('...but my name can still change (only a new photo is refused)',
    test.affected(format('update public.profiles set display_name = %L where id = %L', 'Three', test.uid(3))) = 1);

  -- ---- the deletion takes the photo -------------------------------------------------------------------------------
  perform test.as_service();
  got := public.account_avatar_take(test.uid(3));
  perform test.rec('the deletion answers the photo''s file', got = array[p1]);
  perform test.su();
  perform test.rec('...the profile names no photo any more', (select avatar_path from public.profiles where id = test.uid(3)) is null);
  perform test.rec('...and the file is on the clean-up list, for this person',
    exists (select 1 from private.storage_deletions where bucket = 'user-avatars' and path = p1 and user_id = test.uid(3)));
  perform test.as_service();
  r := public.account_deletion_ready(test.uid(3));
  perform test.rec('the last check counts the listed photo: not ready', not (r ->> 'ready')::boolean and (r -> 'left' ->> 'files')::int = 1);
  perform test.rec('0085''s file steps leave a profile photo alone (their bucket only)',
    public.account_files_take(test.uid(3), 100) = '{}'::text[] and public.account_files_done(test.uid(3), array[p1]) = 0);
  perform test.rec('taking it again answers the same file, listed once',
    public.account_avatar_take(test.uid(3)) = array[p1]);
  perform test.rec('removed and crossed off: 1', public.account_avatar_done(test.uid(3), array[p1, 'other']) = 1);
  r := public.account_deletion_ready(test.uid(3));
  perform test.rec('...then the last check is ready', (r ->> 'ready')::boolean);
  perform test.rec('with nothing listed, taking answers nothing', public.account_avatar_take(test.uid(3)) = '{}'::text[]);

  -- ---- only while a deletion runs ---------------------------------------------------------------------------------
  p3 := test.m_photo(4);
  perform test.as_user(4);
  update public.profiles set avatar_path = p3 where id = test.uid(4);
  perform test.as_service();
  perform test.rec('without a deletion running, the photo is not taken',
    test.error_of(format('select public.account_avatar_take(%L)', test.uid(4))) = 'P0001:account_not_deleting');
  perform test.su();
  perform test.rec('...and stays on the profile', (select avatar_path from public.profiles where id = test.uid(4)) = p3);
  insert into private.account_deletions (user_id, seen_at) values (test.uid(4), clock_timestamp() - interval '20 minutes');
  perform test.as_service();
  perform test.rec('...nor when the deletion was given up (no step in 15 minutes)',
    test.error_of(format('select public.account_avatar_take(%L)', test.uid(4))) = 'P0001:account_not_deleting');
  perform test.as_user(4);
  perform test.rec('a deletion given up refuses no new photo',
    test.affected(format('update public.profiles set avatar_path = %L where id = %L', test.m_photo(4), test.uid(4))) = 1);
  perform test.su();
  update private.account_deletions set seen_at = clock_timestamp() where user_id = test.uid(4);
  perform test.as_user(4);
  perform test.rec('while it runs, taking my photo off myself is still allowed',
    test.affected(format('update public.profiles set avatar_path = null where id = %L', test.uid(4))) = 1);
  perform test.as_service();
  perform test.rec('an unknown person is refused (22023)',
    test.error_of(format('select public.account_avatar_take(%L)', gen_random_uuid())) like '22023:%');
  perform test.rec('...and so is none', test.error_of('select public.account_avatar_take(null)') like '22023:%');

  -- ---- every fresh upload is reserved before it is stored ----------------------------------------------------------
  -- user 5: an upload reserved, then put on the profile: the reservation is resolved in that transaction
  p2 := test.m_photo(5);
  perform test.rec('a fresh upload of mine is reserved before it is stored', public.avatar_file_reserve(test.uid(5), p2));
  perform test.rec('...a second reservation of the same path reserves nothing new, without an error',
    not public.avatar_file_reserve(test.uid(5), p2));
  perform test.su();
  perform test.rec('...reserved once, for me, for at most 10 minutes',
    (select count(*) from private.storage_deletions where path = p2) = 1
    and (select user_id from private.storage_deletions where path = p2) = test.uid(5)
    and (select reserved_until from private.storage_deletions where path = p2)
        between clock_timestamp() + interval '9 minutes' and clock_timestamp() + interval '10 minutes');
  perform test.as_service();
  perform test.rec('a young reservation is not handed out to remove (another device may be assigning it)',
    public.avatar_files_listed(test.uid(5)) = '{}'::text[]);
  perform test.as_user(5);
  perform test.rec('the upload goes on my profile',
    test.affected(format('update public.profiles set avatar_path = %L where id = %L', p2, test.uid(5))) = 1);
  perform test.su();
  perform test.rec('...and its reservation is resolved with it: nothing is listed for that file',
    not exists (select 1 from private.storage_deletions where path = p2));
  -- an upload the server removed again (it failed before it was assigned): crossed off with the removal
  p3 := test.m_photo(5);
  perform test.as_service();
  perform public.avatar_file_reserve(test.uid(5), p3);
  perform test.rec('an upload removed again is crossed off, reserved or not',
    public.account_avatar_done(test.uid(5), array[p3]) = 1);
  perform test.rec('the arguments: a file in someone else''s folder is refused',
    test.error_of(format('select public.avatar_file_reserve(%L, %L)', test.uid(5), test.m_photo(4))) like '22023:%');
  perform test.rec('...and so is a name the server never makes',
    test.error_of(format('select public.avatar_file_reserve(%L, %L)', test.uid(5), test.uid(5) || '/x.jpg')) like '22023:%');
  perform test.rec('...and a path that only ends like one',
    test.error_of(format('select public.avatar_file_reserve(%L, %L)', test.uid(5), 'x/' || test.m_photo(5))) like '22023:%');
  perform test.rec('...and an unknown person',
    test.error_of(format('select public.avatar_file_reserve(%L, %L)', '00000000-0000-4000-8000-00000000abcd',
      '00000000-0000-4000-8000-00000000abcd/' || gen_random_uuid()::text || '.jpg')) like '22023:%');

  -- ---- an upload under way when the deletion begins: its assignment refused, its removal failing ------------------
  -- a second device of user 5 reserves an upload and stores it; then the deletion begins
  q1 := test.m_photo(5);
  perform test.rec('the second device''s upload is reserved', public.avatar_file_reserve(test.uid(5), q1));
  perform test.su();
  insert into private.account_deletions (user_id) values (test.uid(5));
  perform test.as_service();
  perform test.rec('while the deletion runs, no upload is reserved (so none is stored)',
    test.error_of(format('select public.avatar_file_reserve(%L, %L)', test.uid(5), test.m_photo(5))) = 'P0001:account_deleting');
  perform test.as_user(5);
  perform test.rec('the upload stored before cannot go on the profile',
    test.error_of(format('update public.profiles set avatar_path = %L where id = %L', q1, test.uid(5))) = 'P0001:account_deleting');
  -- its removal fails: the server crosses nothing off, so the reservation stays
  perform test.su();
  perform test.rec('...a refused assignment leaves its reservation in place',
    exists (select 1 from private.storage_deletions where path = q1 and reserved_until is not null and user_id = test.uid(5)));
  perform test.as_service();
  got := public.account_avatar_take(test.uid(5));
  perform test.rec('the deletion takes the photo on the profile, not the upload that may still be landing',
    got = array[p2]);
  perform test.rec('...and removes and crosses it off', public.account_avatar_done(test.uid(5), got) = 1);
  r := public.account_deletion_ready(test.uid(5));
  perform test.rec('the last check is not ready while the upload is reserved: the sign-in cannot go',
    not (r ->> 'ready')::boolean and (r -> 'left' ->> 'files')::int = 1);
  -- the device that reserved it died: after 10 minutes the reservation is an ordinary listed file
  perform test.su();
  update private.storage_deletions set reserved_until = clock_timestamp() - interval '1 second' where path = q1;
  perform test.as_service();
  perform test.rec('a reservation that ran out is handed out to the deletion (never a wait without end)',
    public.account_avatar_take(test.uid(5)) = array[q1]);
  perform test.rec('...and to a change of photo', public.avatar_files_listed(test.uid(5)) = array[q1]);
  perform test.rec('...the last check still waits for it', not (public.account_deletion_ready(test.uid(5)) ->> 'ready')::boolean);
  perform test.rec('...until it is removed and crossed off', public.account_avatar_done(test.uid(5), array[q1]) = 1);
  perform test.rec('...then it is ready', (public.account_deletion_ready(test.uid(5)) ->> 'ready')::boolean);
  -- a photo once reserved and then replaced is listed to remove now, as any replaced photo
  perform test.su();
  delete from private.account_deletions where user_id = test.uid(5);
  q2 := test.m_photo(5); q3 := test.m_photo(5);
  perform test.as_service();
  perform public.avatar_file_reserve(test.uid(5), q2);
  perform test.as_user(5);
  update public.profiles set avatar_path = q2 where id = test.uid(5);
  perform test.as_service();
  perform public.avatar_file_reserve(test.uid(5), q3);
  perform test.as_user(5);
  update public.profiles set avatar_path = q3 where id = test.uid(5);
  perform test.su();
  perform test.rec('a photo once reserved and then replaced is listed to remove now, not as a reservation',
    exists (select 1 from private.storage_deletions where path = q2 and user_id = test.uid(5) and reserved_until is null)
    and not exists (select 1 from private.storage_deletions where path = q3));
  delete from private.storage_deletions where user_id = test.uid(5);

  -- ---- the list itself --------------------------------------------------------------------------------------------
  perform test.su();
  perform test.rec('the clean-up list takes profile photos and bottle photos, nothing else',
    test.error_of(format('insert into private.storage_deletions (bucket, path) values (%L, %L)', 'wine-art', 'x/y.png')) like '23514:%');

  -- ---- a photo replaced or taken off is listed, in the same transaction --------------------------------------------
  -- user 6 keeps their account: replacing lists the old photo, taking it off lists that one too
  q1 := test.m_photo(6); q2 := test.m_photo(6); q3 := test.m_photo(6);
  perform test.as_user(6);
  update public.profiles set avatar_path = q1 where id = test.uid(6);
  update public.profiles set avatar_path = q2 where id = test.uid(6);
  perform test.su();
  perform test.rec('a replaced photo is listed, for its owner',
    exists (select 1 from private.storage_deletions where bucket = 'user-avatars' and path = q1 and user_id = test.uid(6)));
  perform test.rec('...the photo on the profile is not',
    not exists (select 1 from private.storage_deletions where path = q2));
  perform test.as_service();
  perform test.rec('the server is told what to remove: the replaced photo, never the one on the profile',
    public.avatar_files_listed(test.uid(6)) = array[q1]);
  -- two statements: avatar_files_listed reads as of the start of the statement that calls it
  perform test.rec('...and crosses it off once removed', public.account_avatar_done(test.uid(6), array[q1]) = 1);
  perform test.rec('...after which nothing is listed', public.avatar_files_listed(test.uid(6)) = '{}'::text[]);
  perform test.as_user(6);
  update public.profiles set avatar_path = null where id = test.uid(6);
  perform test.as_service();
  perform test.rec('a photo taken off is listed too', public.avatar_files_listed(test.uid(6)) = array[q2]);
  -- the person's deletion takes what is listed, though the profile names no photo any more (a stop in between)
  perform test.su();
  insert into private.account_deletions (user_id) values (test.uid(6));
  perform test.as_service();
  perform test.rec('the deletion answers the photo taken off before it, still listed',
    public.account_avatar_take(test.uid(6)) = array[q2]);
  perform test.rec('...and the last check waits for it', ((public.account_deletion_ready(test.uid(6))) -> 'left' ->> 'files')::int = 1);
  perform public.account_avatar_done(test.uid(6), array[q2]);
  perform test.rec('...until it is crossed off', (public.account_deletion_ready(test.uid(6)) ->> 'ready')::boolean);
  -- while the deletion runs, taking a photo off is still allowed, and lists it: the server stopping right after leaves it on the list
  perform test.su();
  delete from private.account_deletions where user_id = test.uid(6);
  update public.profiles set avatar_path = q3 where id = test.uid(6);
  insert into private.account_deletions (user_id) values (test.uid(6));
  perform test.as_user(6);
  perform test.rec('during the deletion I take my photo off',
    test.affected(format('update public.profiles set avatar_path = null where id = %L', test.uid(6))) = 1);
  perform test.as_service();
  perform test.rec('...the server stops before it removes the file: the deletion still answers it',
    public.account_avatar_take(test.uid(6)) = array[q3]);
  perform test.rec('...and is not ready until it is crossed off',
    not (public.account_deletion_ready(test.uid(6)) ->> 'ready')::boolean);
  -- only the server's own form is listed: the files on the list are removed with the service role
  perform test.su();
  delete from private.account_deletions where user_id = test.uid(6);
  delete from private.storage_deletions where user_id = test.uid(6);
  update public.profiles set avatar_path = test.uid(6) || '/older-name.jpg' where id = test.uid(6);
  update public.profiles set avatar_path = null where id = test.uid(6);
  perform test.rec('a photo path of another form is not listed when it is replaced',
    not exists (select 1 from private.storage_deletions where user_id = test.uid(6)));

  -- ---- merging two wines both wished for the same year ---------------------------------------------------------------
  perform test.as_user(1); h := public.create_household('Merging'); code := public.create_invite(h);
  perform test.as_user(2); perform public.join_household(code);

  -- different words: refused, nothing moved, both notes kept
  perform test.as_user(1);
  a := test.m_wine(h, 'Extra'); b := test.m_wine(h, 'Right');
  insert into public.wine_vintages (wine_id, year) values (a, 2018) returning id into va;
  insert into public.bottles (household_id, vintage_id) values (h, va) returning id into bt;
  insert into public.wishlist_items (household_id, wine_id, year, note) values (h, a, 2018, 'one''s words');
  perform test.as_user(2);
  insert into public.wishlist_items (household_id, wine_id, year, note) values (h, b, 2018, 'two''s words');
  perform test.as_service();
  e := test.error_of(format('select public.merge_wines_as_user(%L, %L, %L)', test.uid(2), a, b));
  perform test.rec('both wished for 2018 with different notes: the merge is refused, naming nobody and no note',
    e = 'P0001:wish_notes_differ');
  perform test.su();
  perform test.rec('...nothing moved: the extra, its bottle and both wishes are as they were',
    exists (select 1 from public.wines where id = a)
    and (select vintage_id from public.bottles where id = bt) = va
    and (select note_by from public.wishlist_items where wine_id = a and year = 2018) = test.uid(1)
    and (select note from public.wishlist_items where wine_id = b and year = 2018) = 'two''s words');
  -- the extra's wish has words, the one that stays none: refused too (they would be lost)
  update public.wishlist_items set note = null where wine_id = b and year = 2018;
  perform test.as_service();
  perform test.rec('...also when the wish that stays has no note',
    test.error_of(format('select public.merge_wines_as_user(%L, %L, %L)', test.uid(2), a, b)) = 'P0001:wish_notes_differ');
  -- a merge is the merger's own write: refused while their account deletion runs, nothing moved
  perform test.su();
  insert into private.account_deletions (user_id) values (test.uid(2));
  perform test.as_service();
  perform test.rec('a person whose own account deletion runs cannot merge (0089)',
    test.error_of(format('select public.merge_wines_as_user(%L, %L, %L)', test.uid(2), a, b)) = 'P0001:account_deleting');
  perform test.su();
  delete from private.account_deletions where user_id = test.uid(2);
  perform test.rec('...nothing moved', exists (select 1 from public.wines where id = a));
  -- the same words (spaces around them aside): merged, the wish that stays keeps its note
  update public.wishlist_items set note = '  one''s words ' where wine_id = b and year = 2018;
  perform test.as_service();
  n := public.merge_wines_as_user(test.uid(2), a, b);
  perform test.su();
  perform test.rec('the same words: merged as before, the bottle moved',
    n = 1 and not exists (select 1 from public.wines where id = a)
    and (select count(*) from public.wishlist_items where wine_id = b and year = 2018) = 1);

  -- the extra's note empty: merged, the other note stays
  perform test.as_user(1);
  a := test.m_wine(h, 'Extra 2'); b := test.m_wine(h, 'Right 2');
  insert into public.wishlist_items (household_id, wine_id, year, note) values (h, a, 2019, '   ');
  insert into public.wishlist_items (household_id, wine_id, year, note) values (h, b, 2019, 'keep this');
  insert into public.wishlist_items (household_id, wine_id, year) values (h, a, null);
  insert into public.wishlist_items (household_id, wine_id, year) values (h, b, null);
  insert into public.wishlist_items (household_id, wine_id, year, note) values (h, a, 2020, 'only here');
  perform test.as_service();
  perform public.merge_wines_as_user(test.uid(1), a, b);
  perform test.su();
  perform test.rec('an empty note on the extra''s wish, or none on either: merged, the note that stays kept',
    not exists (select 1 from public.wines where id = a)
    and (select note from public.wishlist_items where wine_id = b and year = 2019) = 'keep this'
    and (select count(*) from public.wishlist_items where wine_id = b and year is null) = 1);
  perform test.rec('...and a wish for a year only the extra had moves with its note and its writer',
    (select note_by from public.wishlist_items where wine_id = b and year = 2020 and note = 'only here') = test.uid(1));

  -- no year on either wish, different notes: the same year, refused
  perform test.as_user(1);
  a := test.m_wine(h, 'Extra 3'); b := test.m_wine(h, 'Right 3');
  insert into public.wishlist_items (household_id, wine_id, note) values (h, a, 'any year, one');
  insert into public.wishlist_items (household_id, wine_id, note) values (h, b, 'any year, other');
  perform test.as_service();
  perform test.rec('wished for no year on both, with different notes: refused',
    test.error_of(format('select public.merge_wines_as_user(%L, %L, %L)', test.uid(1), a, b)) = 'P0001:wish_notes_differ');

  -- ---- what the refusal advises works in both cases it covers -------------------------------------------------------
  -- "Give both wishes the same note, or clear the note on this wine's wish": the person edits the wishes (as the apps
  -- do) and merges again. This wine = the extra (a); the other = the one that stays (b).
  -- 1. both wishes have a note, and they differ
  perform test.as_user(1);
  a := test.m_wine(h, 'Extra 4'); b := test.m_wine(h, 'Right 4');
  insert into public.wishlist_items (household_id, wine_id, year, note) values (h, a, 2014, 'four, mine');
  perform test.as_user(2);
  insert into public.wishlist_items (household_id, wine_id, year, note) values (h, b, 2014, 'four, theirs');
  update public.wishlist_items set note = null where wine_id = b and year = 2014;
  perform test.as_service();
  perform test.rec('clearing the OTHER wine''s note does not help: this wine''s words would still go, so still refused',
    test.error_of(format('select public.merge_wines_as_user(%L, %L, %L)', test.uid(1), a, b)) = 'P0001:wish_notes_differ');
  perform test.as_user(2);
  update public.wishlist_items set note = 'four, mine' where wine_id = b and year = 2014;
  perform test.as_service();
  perform public.merge_wines_as_user(test.uid(1), a, b);
  perform test.su();
  perform test.rec('both notes, different: given the same note, the merge goes through and one wish stays',
    not exists (select 1 from public.wines where id = a)
    and (select count(*) from public.wishlist_items where wine_id = b and year = 2014 and note = 'four, mine') = 1);
  perform test.as_user(1);
  a := test.m_wine(h, 'Extra 5'); b := test.m_wine(h, 'Right 5');
  insert into public.wishlist_items (household_id, wine_id, year, note) values (h, a, 2013, 'five, mine');
  perform test.as_user(2);
  insert into public.wishlist_items (household_id, wine_id, year, note) values (h, b, 2013, 'five, theirs');
  perform test.as_service();
  perform test.rec('(refused first)',
    test.error_of(format('select public.merge_wines_as_user(%L, %L, %L)', test.uid(1), a, b)) = 'P0001:wish_notes_differ');
  perform test.as_user(1);
  update public.wishlist_items set note = null where wine_id = a and year = 2013;
  perform test.as_service();
  perform public.merge_wines_as_user(test.uid(1), a, b);
  perform test.su();
  perform test.rec('both notes, different: with this wine''s note cleared, the merge goes through and the other note stays',
    not exists (select 1 from public.wines where id = a)
    and (select note from public.wishlist_items where wine_id = b and year = 2013) = 'five, theirs');
  -- 2. the wish that stays has no note
  perform test.as_user(1);
  a := test.m_wine(h, 'Extra 6'); b := test.m_wine(h, 'Right 6');
  insert into public.wishlist_items (household_id, wine_id, year, note) values (h, a, 2012, 'six, mine');
  insert into public.wishlist_items (household_id, wine_id, year) values (h, b, 2012);
  perform test.as_service();
  perform test.rec('(refused first: the other wish has no note)',
    test.error_of(format('select public.merge_wines_as_user(%L, %L, %L)', test.uid(1), a, b)) = 'P0001:wish_notes_differ');
  perform test.as_user(1);
  update public.wishlist_items set note = 'six, mine' where wine_id = b and year = 2012;
  perform test.as_service();
  perform public.merge_wines_as_user(test.uid(1), a, b);
  perform test.su();
  perform test.rec('no note on the other wish: with the note copied over, the merge goes through and the note stays',
    not exists (select 1 from public.wines where id = a)
    and (select note from public.wishlist_items where wine_id = b and year = 2012) = 'six, mine');
  perform test.as_user(1);
  a := test.m_wine(h, 'Extra 7'); b := test.m_wine(h, 'Right 7');
  insert into public.wishlist_items (household_id, wine_id, year, note) values (h, a, 2011, 'seven, mine');
  insert into public.wishlist_items (household_id, wine_id, year) values (h, b, 2011);
  perform test.as_service();
  perform test.rec('(refused first, again)',
    test.error_of(format('select public.merge_wines_as_user(%L, %L, %L)', test.uid(1), a, b)) = 'P0001:wish_notes_differ');
  perform test.as_user(1);
  update public.wishlist_items set note = '' where wine_id = a and year = 2011;
  perform test.as_service();
  perform public.merge_wines_as_user(test.uid(1), a, b);
  perform test.su();
  perform test.rec('no note on the other wish: with this wine''s note cleared, the merge goes through',
    not exists (select 1 from public.wines where id = a)
    and (select count(*) from public.wishlist_items where wine_id = b and year = 2011) = 1);

  -- ---- merge_wines kept everything else -------------------------------------------------------------------------
  perform test.su();
  perform test.rec('merge_wines is still for the server only, with a pinned search path',
    not has_function_privilege('authenticated', 'public.merge_wines(uuid, uuid)', 'execute')
    and (select proconfig from pg_proc where oid = 'public.merge_wines(uuid, uuid)'::regprocedure) = array['search_path=""']
    and (select prosecdef from pg_proc where oid = 'public.merge_wines(uuid, uuid)'::regprocedure));
end $$;
rollback;
