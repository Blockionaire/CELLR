-- Migration 0102: folders for the wishlist. Shared by the household and by nobody else; a wish is in one folder of its own
-- household or in none; deleting a folder keeps its wishes; merging two wines keeps the folders. One transaction. Races
-- between sessions: scripts/db-wish-folders-concurrency.sh.
begin;
\ir _api_caller.sql
create function test.f_wine(h uuid, name text) returns uuid language plpgsql as $$
declare p uuid; w uuid;
begin
  insert into public.producers (name, country_code, owner_household_id) values ('Domaine ' || name, 'FR', h) returning id into p;
  insert into public.wines (producer_id, name, wine_type, country_code, owner_household_id)
    values (p, name, 'red', 'FR', h) returning id into w;
  return w;
end $$;
-- the folder's name of a wish, '-' for none and '' when there is no such wish
create function test.f_folder(w uuid, y int) returns text language sql volatile security definer as $$
  select coalesce((select coalesce(f.name, '-') from public.wishlist_items i
                     left join public.wish_folders f on f.id = i.folder_id
                    where i.wine_id = w and i.year is not distinct from y), '') $$;
grant execute on function test.f_wine(uuid, text), test.f_folder(uuid, int) to public;

do $$
declare
  h1 uuid; h2 uuid; code text; a uuid; b uuid; c uuid; theirs uuid;
  summer uuid; gifts uuid; two uuid; w1 uuid; w2 uuid;
begin
  perform test.mk_users(4);
  perform test.as_user(1); h1 := public.create_household('One'); code := public.create_invite(h1);
  perform test.as_user(2); h2 := public.create_household('Two');
  perform test.as_user(3); perform public.join_household(code);          -- user 3 is a plain member of h1
  perform test.su();
  a := test.f_wine(h1, 'Extra'); b := test.f_wine(h1, 'Right'); c := test.f_wine(h1, 'Third'); theirs := test.f_wine(h2, 'Theirs');

  -- ---- rights, by name -------------------------------------------------------------------------------------------
  perform test.rec('a session cannot choose a folder''s household later, its id or its dates',
    not has_column_privilege('authenticated', 'public.wish_folders', 'household_id', 'update')
    and not has_column_privilege('authenticated', 'public.wish_folders', 'id', 'insert')
    and not has_column_privilege('authenticated', 'public.wish_folders', 'created_at', 'insert')
    and not has_column_privilege('authenticated', 'public.wish_folders', 'updated_at', 'update'));
  perform test.rec('the trigger function is no one''s to call',
    not has_function_privilege('authenticated', 'private.wish_folders_limit()', 'execute')
    and not has_function_privilege('service_role', 'private.wish_folders_limit()', 'execute'));
  perform test.rec('replacing merge_wines opens it to no session: only the server merges, for the person who asks',
    not has_function_privilege('authenticated', 'public.merge_wines(uuid, uuid)', 'execute')
    and not has_function_privilege('anon', 'public.merge_wines(uuid, uuid)', 'execute')
    and has_function_privilege('service_role', 'public.merge_wines_as_user(uuid, uuid, uuid)', 'execute')
    and not has_function_privilege('authenticated', 'public.merge_wines_as_user(uuid, uuid, uuid)', 'execute'));

  -- ---- making folders --------------------------------------------------------------------------------------------
  perform test.as_user(1);
  insert into public.wish_folders (household_id, name) values (h1, 'For the summer') returning id into summer;
  perform test.rec('a member makes a folder', summer is not null);
  perform test.as_user(3);
  insert into public.wish_folders (household_id, name) values (h1, 'Presents') returning id into gifts;
  perform test.rec('...and so does another member', gifts is not null);
  perform test.rec('...who sees both', test.count_of('select 1 from public.wish_folders') = 2);
  perform test.rec('the same name again is refused, whatever its capitals',
    test.error_of(format('insert into public.wish_folders (household_id, name) values (%L, %L)', h1, 'PRESENTS')) like '23505:%');
  perform test.rec('an empty name is refused',
    test.error_of(format('insert into public.wish_folders (household_id, name) values (%L, %L)', h1, '')) like '23514:%');
  perform test.rec('...and only spaces', test.denied(format('insert into public.wish_folders (household_id, name) values (%L, %L)', h1, '   ')));
  perform test.rec('...and spaces around it', test.denied(format('insert into public.wish_folders (household_id, name) values (%L, %L)', h1, ' Later')));
  perform test.rec('...and a second line', test.denied(format('insert into public.wish_folders (household_id, name) values (%L, %L)', h1, E'Later\nmore')));
  perform test.rec('...and 61 characters', test.denied(format('insert into public.wish_folders (household_id, name) values (%L, %L)', h1, repeat('x', 61))));
  perform test.rec('60 characters fit',
    test.affected(format('insert into public.wish_folders (household_id, name) values (%L, %L)', h1, repeat('é', 60))) = 1);
  perform test.rec('a member renames a folder someone else made',
    test.affected(format('update public.wish_folders set name = %L where id = %L', 'Summer', summer)) = 1);
  perform test.rec('...also only its capitals',
    test.affected(format('update public.wish_folders set name = %L where id = %L', 'summer', summer)) = 1);
  perform test.rec('...but not to a name that is there',
    test.error_of(format('update public.wish_folders set name = %L where id = %L', 'presents', summer)) like '23505:%');
  perform test.rec('...nor to another household',
    test.error_of(format('update public.wish_folders set household_id = %L where id = %L', h2, summer)) like '42501:%');

  -- ---- another household ----------------------------------------------------------------------------------------
  perform test.as_user(2);
  perform test.rec('another household sees no folder of ours', test.count_of('select 1 from public.wish_folders') = 0);
  perform test.rec('...cannot rename one (0 rows)', test.affected(format('update public.wish_folders set name = %L where id = %L', 'mine', gifts)) = 0);
  perform test.rec('...cannot delete one (0 rows)', test.affected(format('delete from public.wish_folders where id = %L', gifts)) = 0);
  perform test.rec('...cannot make one with us: 42501',
    test.error_of(format('insert into public.wish_folders (household_id, name) values (%L, %L)', h1, 'Spy')) like '42501:%');
  insert into public.wish_folders (household_id, name) values (h2, 'Presents') returning id into two;
  perform test.rec('the same name in another household is another folder', two is not null);
  perform test.as_anon();
  perform test.rec('a visitor has no access', test.denied('select 1 from public.wish_folders'));

  -- ---- a wish in a folder ----------------------------------------------------------------------------------------
  perform test.as_user(1);
  insert into public.wishlist_items (household_id, wine_id, year, note) values (h1, a, 2015, 'as before') returning id into w1;
  perform test.rec('a wish added as before is in no folder', test.f_folder(a, 2015) = '-');
  insert into public.wishlist_items (household_id, wine_id, folder_id) values (h1, c, gifts) returning id into w2;
  perform test.rec('a wish can be added into a folder', test.f_folder(c, null) = 'Presents');
  perform test.as_user(3);
  perform test.rec('another member moves it into a folder',
    test.affected(format('update public.wishlist_items set folder_id = %L where id = %L', summer, w1)) = 1 and test.f_folder(a, 2015) = 'summer');
  perform test.rec('...into another, and it is then in that one only',
    test.affected(format('update public.wishlist_items set folder_id = %L where id = %L', gifts, w1)) = 1 and test.f_folder(a, 2015) = 'Presents');
  perform test.rec('...and out of it',
    test.affected(format('update public.wishlist_items set folder_id = null where id = %L', w1)) = 1 and test.f_folder(a, 2015) = '-');
  perform test.rec('a folder of another household is refused',
    test.error_of(format('update public.wishlist_items set folder_id = %L where id = %L', two, w1)) like '23503:%');
  perform test.rec('...in the same words as one that does not exist, so nothing is learned from it',
    split_part(test.error_of(format('update public.wishlist_items set folder_id = %L where id = %L', two, w1)), 'Key', 1)
    = split_part(test.error_of(format('update public.wishlist_items set folder_id = %L where id = %L', gen_random_uuid(), w1)), 'Key', 1));
  perform test.rec('...and so when adding',
    test.error_of(format('insert into public.wishlist_items (household_id, wine_id, year, folder_id) values (%L, %L, 2001, %L)', h1, a, two)) like '23503:%');
  perform test.as_user(2);
  perform test.rec('another household cannot move our wish (0 rows)',
    test.affected(format('update public.wishlist_items set folder_id = %L where id = %L', two, w1)) = 0);
  perform test.as_service();
  perform test.rec('the server cannot either: the database keeps wish and folder in one household',
    test.error_of(format('update public.wishlist_items set folder_id = %L where id = %L', two, w1)) like '23503:%');

  -- ---- deleting a folder -----------------------------------------------------------------------------------------
  perform test.as_user(1);
  update public.wishlist_items set folder_id = summer where id = w1;
  perform test.as_user(3);
  perform test.rec('a member deletes a folder', test.affected(format('delete from public.wish_folders where id = %L', summer)) = 1);
  perform test.rec('...its wish stays, in no folder, with its note and household',
    exists (select 1 from public.wishlist_items where id = w1 and folder_id is null and note = 'as before' and household_id = h1));
  perform test.rec('...and a wish in another folder stays there', test.f_folder(c, null) = 'Presents');

  -- ---- merging two wines -----------------------------------------------------------------------------------------
  -- the extra: 2015 in Summer, 2016 in Presents, 2017 in Presents, any vintage in none
  -- the other: 2016 in none, 2017 in Summer
  perform test.as_user(1);
  insert into public.wish_folders (household_id, name) values (h1, 'Summer') returning id into summer;
  update public.wishlist_items set folder_id = summer where id = w1;
  insert into public.wishlist_items (household_id, wine_id, year, folder_id) values (h1, a, 2016, gifts), (h1, a, 2017, gifts);
  insert into public.wishlist_items (household_id, wine_id) values (h1, a);
  insert into public.wishlist_items (household_id, wine_id, year, folder_id, max_price_cents) values (h1, b, 2016, null, 1500), (h1, b, 2017, summer, null);
  perform test.as_api_caller(3);
  perform public.merge_wines(a, b);
  perform test.rec('a wish that moves to the other wine stays in its folder, note and all',
    test.f_folder(b, 2015) = 'Summer' and (select note from public.wishlist_items where wine_id = b and year = 2015) = 'as before');
  perform test.rec('of two wishes for one year, the one that stays gets the folder of the other when it had none',
    test.f_folder(b, 2016) = 'Presents');
  perform test.rec('...and keeps its own price', (select max_price_cents from public.wishlist_items where wine_id = b and year = 2016) = 1500);
  perform test.rec('...but stays where it is when it has a folder', test.f_folder(b, 2017) = 'Summer');
  perform test.rec('a wish without a folder moves without one', test.f_folder(b, null) = '-');
  perform test.rec('four wishes, one for each year and one for any',
    (select count(*) from public.wishlist_items where wine_id = b) = 4 and (select count(*) from public.wishlist_items where wine_id = a) = 0);
  perform test.rec('no folder was changed by it', test.count_of('select 1 from public.wish_folders') = 3);
  -- 0096's own rule still holds with a folder on both
  perform test.su();
  a := test.f_wine(h1, 'Extra two');
  perform test.as_user(1);
  insert into public.wishlist_items (household_id, wine_id, year, folder_id, max_price_cents) values (h1, a, 2017, gifts, 2500);
  perform test.as_api_caller(1);
  perform public.merge_wines(a, b);
  perform test.rec('the price is still filled in when only the folder is there already',
    (select max_price_cents from public.wishlist_items where wine_id = b and year = 2017) = 2500 and test.f_folder(b, 2017) = 'Summer');

  -- ---- at most 50 ------------------------------------------------------------------------------------------------
  perform test.as_user(2);
  insert into public.wish_folders (household_id, name) select h2, 'Folder ' || i from generate_series(1, 49) as i;
  perform test.rec('50 folders fit', test.count_of('select 1 from public.wish_folders') = 50);
  perform test.rec('...one more is refused',
    test.error_of(format('insert into public.wish_folders (household_id, name) values (%L, %L)', h2, 'One more')) = 'P0001:wish_folders_full');
  perform test.as_user(1);
  perform test.rec('...someone else is told only that it is not theirs, not that it is full',
    test.error_of(format('insert into public.wish_folders (household_id, name) values (%L, %L)', h2, 'Spy')) like '42501:%');
  perform test.as_user(2);
  delete from public.wish_folders where id = two;
  perform test.rec('with 49, two in one go are refused, both of them',
    test.error_of(format('insert into public.wish_folders (household_id, name) values (%L, %L), (%L, %L)', h2, 'A', h2, 'B')) = 'P0001:wish_folders_full'
    and test.count_of('select 1 from public.wish_folders') = 49);
  perform test.rec('...and after deleting one there is room again',
    test.affected(format('insert into public.wish_folders (household_id, name) values (%L, %L)', h2, 'One more')) = 1);

  -- ---- leaving, and a household that goes ------------------------------------------------------------------------
  perform test.as_user(3);
  delete from public.household_members where household_id = h1 and user_id = test.uid(3);
  perform test.rec('a member who leaves no longer sees the folders', test.count_of('select 1 from public.wish_folders') = 0);
  perform test.su();
  perform test.rec('...the folders they made stay with the household', (select count(*) from public.wish_folders where household_id = h1) = 3);
  delete from public.households where id = h1;
  perform test.rec('a household that is deleted takes its folders and wishes along, and nobody else''s',
    (select count(*) from public.wish_folders where household_id = h1) = 0
    and (select count(*) from public.wishlist_items where household_id = h1) = 0
    and (select count(*) from public.wish_folders where household_id = h2) = 50);
end $$;
rollback;
