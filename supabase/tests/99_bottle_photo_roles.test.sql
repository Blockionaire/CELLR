-- 20261211000061_bottle_photo_roles.sql: roles, content hashes, withdrawal, the admin's duplicate count, and the
-- retention proposal (switched off). Storage is the shim's storage.objects table: no real file is involved.
begin;
\ir _api_caller.sql
create function test.r_put(path text) returns void language sql security definer as $$
  insert into storage.objects (bucket_id, name) values ('bottle-submissions', path)
$$;
grant execute on function test.r_put(text) to public;
-- one photo of a contribution: {path, width, height} plus a role and a hash where given ('' = left out)
create function test.r_photo(name text, role text, sha text) returns jsonb language plpgsql as $$
begin
  perform test.r_put(auth.uid() || '/' || name);
  return jsonb_build_object('path', auth.uid() || '/' || name, 'width', 1200, 'height', 1600)
    || case when role <> '' then jsonb_build_object('role', role) else '{}'::jsonb end
    || case when sha <> '' then jsonb_build_object('sha256', sha) else '{}'::jsonb end;
end $$;
grant execute on function test.r_photo(text, text, text) to public;
create function test.r_sha(c text) returns text language sql immutable as $$ select repeat(c, 64) $$;
grant execute on function test.r_sha(text) to public;
create function test.r_images(sid uuid) returns text language sql security definer as $$
  select coalesce(string_agg(position || ':' || coalesce(role, '-') || ':' || coalesce(left(content_sha256, 1), '-'), ' '
                             order by position), '')
    from public.bottle_photo_images where submission_id = sid
$$;
grant execute on function test.r_images(uuid) to public;
create function test.r_ledger(u uuid) returns bigint language sql security definer as $$
  select coalesce(sum(points), 0) from public.account_points where user_id = u
$$;
grant execute on function test.r_ledger(uuid) to public;
create function test.r_count() returns bigint language sql security definer as $$
  select count(*) from public.bottle_photo_submissions
$$;
grant execute on function test.r_count() to public;
create function test.r_status(w uuid) returns text language sql as $$
  select status || ':' || points from public.bottle_photo_status(array[w])
$$;
grant execute on function test.r_status(uuid) to public;

do $$
declare h1 uuid; h2 uuid; code text; cp uuid; cw uuid; cw2 uuid; cw3 uuid; cw4 uuid; v1 uuid; v2 uuid; v3 uuid; v4 uuid;
        r jsonb; s1 uuid; s2 uuid; s3 uuid; s4 uuid; s5 uuid; old uuid; art uuid; j jsonb; act record;
begin
  perform test.mk_users(4);
  perform test.as_api_caller(1); h1 := public.create_household('Roles 1'); code := public.create_invite(h1);
  perform test.as_api_caller(2); perform public.join_household(code);             -- users 1 and 2 share household 1
  perform test.as_api_caller(3); h2 := public.create_household('Roles 2');        -- user 3: another household

  perform test.su();
  insert into public.producers (name, country_code, status, origin) values ('Domaine Rôle', 'FR', 'canonical', 'verified')
    returning id into cp;
  insert into public.wines (producer_id, name, wine_type, country_code, status, origin)
    values (cp, 'Un', 'red', 'FR', 'canonical', 'verified') returning id into cw;
  insert into public.wines (producer_id, name, wine_type, country_code, status, origin)
    values (cp, 'Deux', 'red', 'FR', 'canonical', 'verified') returning id into cw2;
  insert into public.wines (producer_id, name, wine_type, country_code, status, origin)
    values (cp, 'Trois', 'white', 'FR', 'canonical', 'verified') returning id into cw3;
  insert into public.wines (producer_id, name, wine_type, country_code, status, origin)
    values (cp, 'Quatre', 'white', 'FR', 'canonical', 'verified') returning id into cw4;
  insert into public.wine_vintages (wine_id, year) values (cw, 2016) returning id into v1;
  insert into public.wine_vintages (wine_id, year) values (cw2, 2017) returning id into v2;
  insert into public.wine_vintages (wine_id, year) values (cw3, 2018) returning id into v3;
  insert into public.wine_vintages (wine_id, year) values (cw4, 2019) returning id into v4;
  insert into public.bottles (household_id, vintage_id) values (h1, v1), (h1, v2), (h1, v3), (h1, v4), (h2, v1), (h2, v2);

  -- ---- the shape of what was added, and who may touch it ----------------------------------------------------------
  perform test.rec('the new columns are not granted to a signed-in person (role, hash, purge mark, ledger link)',
    not has_column_privilege('authenticated', 'public.bottle_photo_images', 'role', 'select')
    and not has_column_privilege('authenticated', 'public.bottle_photo_images', 'content_sha256', 'select')
    and not has_column_privilege('authenticated', 'public.bottle_photo_submissions', 'photos_purged_at', 'select')
    and not has_column_privilege('authenticated', 'public.account_points', 'submission_id', 'select')
    and not has_column_privilege('anon', 'public.bottle_photo_images', 'content_sha256', 'select'));
  perform test.rec('the active contribution is for signed-in people; sending and withdrawing go through the server '
                   || '(20261228000078); none of it is for anonymous callers',
    not has_function_privilege('authenticated', 'public.submit_bottle_photos(uuid, jsonb, boolean)', 'execute')
    and has_function_privilege('authenticated', 'public.bottle_photo_active(uuid[])', 'execute')
    and not has_function_privilege('authenticated', 'public.withdraw_bottle_photos(uuid)', 'execute')
    and has_function_privilege('service_role', 'public.submit_bottle_photos_as_user(uuid, uuid, jsonb, boolean)', 'execute')
    and has_function_privilege('service_role', 'public.withdraw_bottle_photos_as_user(uuid, uuid)', 'execute')
    and not has_function_privilege('anon', 'public.submit_bottle_photos(uuid, jsonb, boolean)', 'execute')
    and not has_function_privilege('anon', 'public.bottle_photo_active(uuid[])', 'execute')
    and not has_function_privilege('anon', 'public.withdraw_bottle_photos(uuid)', 'execute'));
  perform test.rec('the admin view, the paths, the retention report and the purge are for the service role only',
    (select bool_and(has_function_privilege('service_role', f, 'execute')
                     and not has_function_privilege('authenticated', f, 'execute')
                     and not has_function_privilege('anon', f, 'execute'))
       from unnest(array['public.admin_bottle_photo(uuid)', 'public.bottle_photo_paths_of(uuid)',
                         'public.bottle_photo_retention_report(int, int)', 'public.purge_bottle_photo_raws(int)']) f));
  perform test.rec('nobody but the owner of the database can read or write the retention settings',
    (select bool_and(not has_table_privilege(ro, 'private.bottle_photo_settings', 'select')
                     and not has_table_privilege(ro, 'private.bottle_photo_settings', 'update'))
       from unnest(array['anon', 'authenticated', 'service_role']) ro)
    and not has_function_privilege('service_role', 'private.bottle_photo_retention_due(int, int)', 'execute'));
  perform test.rec('every function of this step has an empty search_path and runs as its definer',
    (select count(*) = 8 and bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where (n.nspname, p.proname) in (('public', 'submit_bottle_photos'), ('public', 'bottle_photo_active'),
        ('public', 'withdraw_bottle_photos'), ('public', 'admin_bottle_photo'), ('public', 'bottle_photo_paths_of'),
        ('private', 'bottle_photo_retention_due'), ('public', 'bottle_photo_retention_report'),
        ('public', 'purge_bottle_photo_raws'))));
  perform test.rec('retention is switched off as shipped: both periods are null',
    (select rejected_retention_days is null and published_retention_days is null from private.bottle_photo_settings));

  -- ---- a client that sends no roles and no hashes is served exactly as before -------------------------------------
  perform test.as_api_caller(1);
  r := public.submit_bottle_photos(v1, jsonb_build_array(test.r_photo('old1.jpg', '', ''), test.r_photo('old2.jpg', '', '')), true);
  old := (r->>'id')::uuid;
  perform test.rec('without roles: accepted, numbered in order, no role and no hash stored, the reward paid',
    (r->>'points')::int = 10 and test.r_images(old) = '1:-:- 2:-:-' and test.r_ledger(test.uid(1)) = 10);
  perform test.rec('...and the earlier refusals still hold (no consent; a second one while the first is active)',
    test.error_of(format('select public.submit_bottle_photos(%L, %L::jsonb, false)', v2,
      jsonb_build_array(test.r_photo('nc.jpg', '', '')))) = '22023:consent_required'
    and test.error_of(format('select public.submit_bottle_photos(%L, %L::jsonb, true)', v1,
      jsonb_build_array(test.r_photo('twice.jpg', 'front', '')))) = 'P0001:already_contributed');

  -- ---- roles --------------------------------------------------------------------------------------------------------
  perform test.rec('roles for some photos only are refused',
    test.error_of(format('select public.submit_bottle_photos(%L, %L::jsonb, true)', v2,
      jsonb_build_array(test.r_photo('a1.jpg', 'front', ''), test.r_photo('a2.jpg', '', '')))) = '22023:bad_roles');
  perform test.rec('a contribution without a front is refused',
    test.error_of(format('select public.submit_bottle_photos(%L, %L::jsonb, true)', v2,
      jsonb_build_array(test.r_photo('b1.jpg', 'back', ''), test.r_photo('b2.jpg', 'extra', '')))) = '22023:bad_roles');
  perform test.rec('the same role twice is refused (two fronts; two backs)',
    test.error_of(format('select public.submit_bottle_photos(%L, %L::jsonb, true)', v2,
      jsonb_build_array(test.r_photo('c1.jpg', 'front', ''), test.r_photo('c2.jpg', 'front', '')))) = '22023:bad_roles'
    and test.error_of(format('select public.submit_bottle_photos(%L, %L::jsonb, true)', v2,
      jsonb_build_array(test.r_photo('c3.jpg', 'front', ''), test.r_photo('c4.jpg', 'back', ''),
                        test.r_photo('c5.jpg', 'back', '')))) = '22023:bad_roles');
  perform test.rec('an unknown role is refused',
    test.error_of(format('select public.submit_bottle_photos(%L, %L::jsonb, true)', v2,
      jsonb_build_array(test.r_photo('d1.jpg', 'side', '')))) = '22023:bad_roles');
  perform test.rec('...and none of those recorded anything', test.r_count() = 1);

  -- ---- content: twice in one contribution ---------------------------------------------------------------------------
  perform test.rec('the same bytes twice in one contribution are refused, whatever their names',
    test.error_of(format('select public.submit_bottle_photos(%L, %L::jsonb, true)', v2,
      jsonb_build_array(test.r_photo('e1.jpg', 'front', test.r_sha('a')), test.r_photo('e2.jpg', 'back', test.r_sha('a')))))
      = 'P0001:duplicate_photo');
  perform test.rec('a hash that is not 64 hex characters is refused',
    test.error_of(format('select public.submit_bottle_photos(%L, %L::jsonb, true)', v2,
      jsonb_build_array(test.r_photo('e3.jpg', 'front', 'ABC')))) = '22023:bad_photos');

  r := public.submit_bottle_photos(v2, jsonb_build_array(
         test.r_photo('f1.jpg', 'front', test.r_sha('a')), test.r_photo('f2.jpg', 'extra', test.r_sha('b'))), true);
  s1 := (r->>'id')::uuid;
  perform test.rec('front and extra view, no back: stored by role (position 2 is the extra view, and says so)',
    (r->>'points')::int = 10 and test.r_images(s1) = '1:front:a 2:extra:b');
  perform test.rec('a signed-in person cannot read a photo row, its role or its hash, not even their own',
    test.denied('select role from public.bottle_photo_images')
    and test.denied('select content_sha256 from public.bottle_photo_images')
    and test.denied('select photos_purged_at from public.bottle_photo_submissions')
    and test.denied('select submission_id from public.account_points')
    and test.denied('select * from private.bottle_photo_settings'));

  -- ---- my active contribution ---------------------------------------------------------------------------------------
  select * into act from public.bottle_photo_active(array[cw2]);
  perform test.rec('my active contribution: its id, what it earned, and that it can be withdrawn',
    act.submission_id = s1 and act.points = 10 and act.withdrawable);
  perform test.as_api_caller(2);
  perform test.rec('another member of my household sees no active contribution of mine',
    (select count(*) from public.bottle_photo_active(array[cw, cw2])) = 0);
  perform test.rec('...and cannot withdraw it, nor read it',
    test.error_of(format('select public.withdraw_bottle_photos(%L)', s1)) = 'P0001:not_found'
    and (select count(*) from public.bottle_photo_submissions) = 0);
  perform test.as_api_caller(3);
  perform test.rec('a person of another household cannot withdraw it either, and sees none of it',
    test.error_of(format('select public.withdraw_bottle_photos(%L)', s1)) = 'P0001:not_found'
    and (select count(*) from public.bottle_photo_active(array[cw2])) = 0
    and (select count(*) from public.bottle_photo_submissions) = 0);
  perform test.as_anon();
  perform test.rec('an anonymous caller cannot withdraw or ask',
    test.denied(format('select public.withdraw_bottle_photos(%L)', s1))
    and test.denied(format('select * from public.bottle_photo_active(array[%L]::uuid[])', cw2)));

  -- ---- the same bytes from another person: accepted, said to nobody but the admin -----------------------------------
  perform test.as_api_caller(3);
  r := public.submit_bottle_photos(v2, jsonb_build_array(test.r_photo('g1.jpg', 'front', test.r_sha('a'))), true);
  s2 := (r->>'id')::uuid;
  perform test.rec('the same bytes from another person are accepted like any photo (and rewarded)',
    (r->>'points')::int = 10 and test.r_images(s2) = '1:front:a');
  perform test.as_api_caller(1);
  r := public.submit_bottle_photos(v3, jsonb_build_array(test.r_photo('g2.jpg', 'front', test.r_sha('b'))), true);
  s3 := (r->>'id')::uuid;
  perform test.rec('the same bytes from the same person for ANOTHER wine are accepted',
    (r->>'points')::int = 10 and test.r_images(s3) = '1:front:b');
  perform test.rec('the admin view is not for a signed-in person',
    test.denied(format('select public.admin_bottle_photo(%L)', s1)));
  perform test.as_service();
  j := public.admin_bottle_photo(s1);
  perform test.rec('the admin sees each photo''s role, and how many other contributions hold the same bytes',
    j->'photos'->0->>'role' = 'front' and (j->'photos'->0->>'duplicates')::int = 1
    and (j->'photos'->0->>'duplicateOf')::uuid = s2
    and j->'photos'->1->>'role' = 'extra' and (j->'photos'->1->>'duplicates')::int = 1
    and (j->'photos'->1->>'duplicateOf')::uuid = s3);
  perform test.rec('...the hash itself is in nothing the admin view returns',
    j::text not like '%' || test.r_sha('a') || '%' and j::text not like '%sha%');
  j := public.admin_bottle_photo(old);
  perform test.rec('an older contribution: no role (shown by position), no duplicates counted',
    j->'photos'->0->'role' = 'null'::jsonb and (j->'photos'->0->>'duplicates')::int = 0
    and j->'photos'->0->'duplicateOf' = 'null'::jsonb and jsonb_array_length(j->'photos') = 2
    and j->'photosPurgedAt' = 'null'::jsonb);

  -- ---- after a rejection: the very same bytes for the same wine are refused, new ones are welcome ------------------
  perform public.admin_review_bottle_photo(s1, 'rejected', null, 'not a bottle', test.uid(4));
  perform test.as_api_caller(1);
  perform test.rec('a rejected contribution cannot be withdrawn (nothing is waiting)',
    test.error_of(format('select public.withdraw_bottle_photos(%L)', s1)) = 'P0001:not_withdrawable'
    and (select count(*) from public.bottle_photo_active(array[cw2])) = 0);
  perform test.rec('the same bytes again after my rejection, for the same wine, are refused',
    test.error_of(format('select public.submit_bottle_photos(%L, %L::jsonb, true)', v2,
      jsonb_build_array(test.r_photo('h1.jpg', 'front', test.r_sha('c')), test.r_photo('h2.jpg', 'back', test.r_sha('b')))))
      = 'P0001:photo_rejected_before');
  perform test.rec('...also when sent without roles',
    test.error_of(format('select public.submit_bottle_photos(%L, %L::jsonb, true)', v2,
      jsonb_build_array(test.r_photo('h3.jpg', '', test.r_sha('a'))))) = 'P0001:photo_rejected_before');
  perform test.rec('...my rejected bytes are still welcome for a wine they were not rejected for',
    (public.submit_bottle_photos(v4, jsonb_build_array(test.r_photo('h4.jpg', 'front', test.r_sha('a'))), true)->>'points')::int = 10);
  perform test.as_api_caller(3);
  perform test.rec('another person''s rejection says nothing to me: my own contribution with those bytes stands',
    (select count(*) from public.bottle_photo_active(array[cw2]) a where a.submission_id = s2) = 1);
  perform test.as_api_caller(1);
  r := public.submit_bottle_photos(v2, jsonb_build_array(test.r_photo('i1.jpg', 'front', test.r_sha('d'))), true);
  s4 := (r->>'id')::uuid;
  perform test.rec('new photos after a rejection are accepted, and earn nothing more',
    (r->>'points')::int = 0 and test.r_status(cw2) = 'submitted:10');

  -- ---- withdrawal ---------------------------------------------------------------------------------------------------
  select * into act from public.bottle_photo_active(array[cw2]);
  perform test.rec('the replacement is my active contribution: it earned nothing itself',
    act.submission_id = s4 and act.points = 0 and act.withdrawable);
  r := public.withdraw_bottle_photos(s4);
  perform test.rec('withdrawing a contribution that earned nothing: gone, its file named, the earlier points untouched',
    (r->>'points')::int = 0 and r->'paths' = jsonb_build_array(test.uid(1) || '/i1.jpg')
    and test.r_status(cw2) = 'rejected:10' and test.r_ledger(test.uid(1)) = 40);
  perform test.rec('...a second withdrawal finds nothing',
    test.error_of(format('select public.withdraw_bottle_photos(%L)', s4)) = 'P0001:not_found');

  r := public.withdraw_bottle_photos(s3);
  perform test.rec('withdrawing a contribution that earned points takes exactly those points back',
    (r->>'points')::int = 10 and test.r_ledger(test.uid(1)) = 30 and test.r_status(cw3) = 'eligible:0'
    and test.r_images(s3) = '' and r->'paths' = jsonb_build_array(test.uid(1) || '/g2.jpg'));
  r := public.submit_bottle_photos(v3, jsonb_build_array(test.r_photo('j1.jpg', 'front', test.r_sha('b'))), true);
  s3 := (r->>'id')::uuid;
  perform test.rec('after a withdrawal the wine can be contributed to again, and the reward is earned once more, once',
    (r->>'points')::int = 10 and test.r_ledger(test.uid(1)) = 40);

  perform test.as_service();
  perform public.admin_review_bottle_photo(s3, 'approved', null, null, test.uid(4));
  perform test.as_api_caller(1);
  perform test.rec('an approved contribution can still be withdrawn',
    (select withdrawable from public.bottle_photo_active(array[cw3])));
  r := public.withdraw_bottle_photos(old);
  perform test.rec('a contribution from before this step, with two photos: both files named, its reward taken back',
    (r->>'points')::int = 10 and jsonb_array_length(r->'paths') = 2 and test.r_ledger(test.uid(1)) = 30);

  -- a reward whose ledger row cannot be told for certain is never guessed
  perform test.su();
  update public.account_points set submission_id = null where submission_id = s3;
  perform test.as_api_caller(1);
  perform test.rec('a rewarded contribution without a linked ledger row is refused, and nothing changes',
    test.error_of(format('select public.withdraw_bottle_photos(%L)', s3)) = 'P0001:points_not_reversible'
    and test.r_ledger(test.uid(1)) = 30 and test.r_status(cw3) = 'submitted:10');
  perform test.su();
  update public.account_points set submission_id = s3 where user_id = test.uid(1) and ref_id = cw3;

  -- a contribution a picture was published from cannot be withdrawn; the picture is another object
  perform test.as_service();
  art := public.admin_add_bottle_art(cw3, cw3 || '/art.png', 'image/png', 400, 1200, null, test.uid(4));
  perform public.admin_publish_bottle_art(art, array[s3], test.uid(4));
  perform test.as_api_caller(1);
  perform test.rec('once a picture was published from it, a contribution cannot be withdrawn',
    test.error_of(format('select public.withdraw_bottle_photos(%L)', s3)) = 'P0001:not_withdrawable'
    and test.r_ledger(test.uid(1)) = 30);
  perform test.as_api_caller(3);
  r := public.withdraw_bottle_photos(s2);
  perform test.su();
  perform test.rec('withdrawing never removes a published picture',
    (select published_at is not null from public.wine_bottle_art where id = art));

  -- ---- retention: off as shipped, and what switching it on would do -------------------------------------------------
  -- s1: rejected (user 1, two photos). s3: used, picture published (user 1, one photo). Both made "old" here.
  update public.bottle_photo_submissions set reviewed_at = now() - interval '100 days' where id in (s1, s3);
  update public.wine_bottle_art set published_at = now() - interval '100 days' where id = art;
  perform test.as_api_caller(1);
  perform test.rec('the report and the purge are not for a signed-in person',
    test.denied('select public.bottle_photo_retention_report(30, 30)')
    and test.denied('select public.purge_bottle_photo_raws(10)'));
  perform test.as_service();
  perform test.rec('the service role cannot switch retention on',
    test.denied('update private.bottle_photo_settings set rejected_retention_days = 30'));
  j := public.bottle_photo_retention_report(null, null);
  perform test.rec('switched off: nothing is due, whatever its age',
    j->'configured' = '{"rejectedDays": null, "publishedDays": null}'::jsonb
    and (j->'due'->>'rejected')::int = 0 and (j->'due'->>'published')::int = 0 and (j->'due'->>'photos')::int = 0);
  j := public.bottle_photo_retention_report(90, 30);
  perform test.rec('a preview counts what WOULD be due under periods that are not set, and changes nothing',
    (j->'preview'->>'rejected')::int = 1 and (j->'preview'->>'published')::int = 1
    and (j->'preview'->>'photos')::int = 3 and (j->'due'->>'photos')::int = 0);
  perform test.rec('...a preview of a longer period finds nothing, and a period under a week is not a period',
    (public.bottle_photo_retention_report(365, 365)->'preview'->>'photos')::int = 0
    and (public.bottle_photo_retention_report(0, 1)->'preview'->>'photos')::int = 0);
  j := public.purge_bottle_photo_raws(100);
  perform test.rec('switched off: the purge removes nothing and says so',
    j = '{"enabled": false, "purged": 0, "paths": []}'::jsonb
    and test.r_images(s1) = '1:front:a 2:extra:b' and test.r_images(s3) = '1:front:b');

  perform test.su();
  perform test.rec('a period shorter than a week cannot be set at all',
    test.denied('update private.bottle_photo_settings set rejected_retention_days = 0')
    and test.denied('update private.bottle_photo_settings set published_retention_days = 6'));
  update private.bottle_photo_settings set rejected_retention_days = 90;   -- what a later migration would do
  perform test.as_service();
  j := public.bottle_photo_retention_report(null, null);
  perform test.rec('with a period for rejected photos only: the rejected contribution is due, the published one is not',
    (j->'due'->>'rejected')::int = 1 and (j->'due'->>'published')::int = 0 and (j->'due'->>'photos')::int = 2);
  perform test.rec('...a limit of nothing purges nothing',
    (public.purge_bottle_photo_raws(0)->>'purged')::int = 0 and test.r_images(s1) = '1:front:a 2:extra:b');
  j := public.purge_bottle_photo_raws(100);
  perform test.rec('the purge removes the photo rows (and their hashes) of what is due, and names the files',
    (j->>'enabled')::boolean and (j->>'purged')::int = 1 and jsonb_array_length(j->'paths') = 2
    and j->'paths' @> jsonb_build_array(test.uid(1) || '/f1.jpg', test.uid(1) || '/f2.jpg')
    and test.r_images(s1) = '' and test.r_images(s3) = '1:front:b');
  perform test.su();
  perform test.rec('...the contribution''s record stays: status, review, points, and the moment its photos went',
    (select status = 'rejected' and admin_note = 'not a bottle' and reward_points = 10 and photos_purged_at is not null
       from public.bottle_photo_submissions where id = s1)
    and test.r_ledger(test.uid(1)) = 30);
  perform test.as_service();
  perform test.rec('...a second run finds nothing more',
    (public.purge_bottle_photo_raws(100)->>'purged')::int = 0);
  j := public.admin_bottle_photo(s1);
  perform test.rec('the admin sees that the raw photos were removed, and no photo to open',
    j->>'photosPurgedAt' is not null and jsonb_array_length(j->'photos') = 0);
  perform test.rec('a purged contribution no longer names files (so the sweep may take what is left of them)',
    not (public.bottle_photo_paths_of(test.uid(1)) && array[test.uid(1) || '/f1.jpg', test.uid(1) || '/f2.jpg'])
    and public.bottle_photo_paths_of(test.uid(1)) @> array[test.uid(1) || '/j1.jpg']);
  perform test.as_api_caller(1);
  perform test.rec('for the sender nothing changes: the wine still reads "rejected", with the points earned',
    test.r_status(cw2) = 'rejected:10');
  perform test.rec('...and the purged bytes are forgotten: sending them again is accepted',
    (public.submit_bottle_photos(v2, jsonb_build_array(test.r_photo('k1.jpg', 'front', test.r_sha('a'))), true)->>'points')::int = 0);

  perform test.su();
  update private.bottle_photo_settings set published_retention_days = 30;
  -- a picture that is no longer published keeps its photos
  update public.wine_bottle_art set published_at = null where id = art;
  perform test.as_service();
  perform test.rec('photos of a contribution whose picture is not published now are not due',
    (public.bottle_photo_retention_report(null, null)->'due'->>'published')::int = 0);
  perform test.su();
  update public.wine_bottle_art set published_at = now() - interval '100 days' where id = art;
  perform test.as_service();
  j := public.purge_bottle_photo_raws(100);
  perform test.rec('with a period for published pictures: the raw photos go, the picture and the record stay',
    (j->>'purged')::int = 1 and j->'paths' = jsonb_build_array(test.uid(1) || '/j1.jpg') and test.r_images(s3) = '');
  perform test.su();
  perform test.rec('...the published picture is untouched and the contribution still says which picture it made',
    (select published_at is not null from public.wine_bottle_art where id = art)
    and (select status = 'used' and art_id = art from public.bottle_photo_submissions where id = s3));

  -- ---- deleting the account still takes everything -----------------------------------------------------------------
  -- (user 2: a member, not the last owner of a household, so the account can go without handing anything over)
  perform test.as_api_caller(2);
  r := public.submit_bottle_photos(v4, jsonb_build_array(
         test.r_photo('z1.jpg', 'front', test.r_sha('e')), test.r_photo('z2.jpg', 'back', test.r_sha('f'))), true);
  s5 := (r->>'id')::uuid;
  perform test.su();
  perform test.rec('before: the person has a contribution, two photo rows with hashes, and points',
    test.r_images(s5) = '1:front:e 2:back:f' and test.r_ledger(test.uid(2)) = 10);
  delete from auth.users where id = test.uid(2);
  perform test.rec('deleting the account removes the person''s contributions, photo rows, hashes and ledger',
    (select count(*) from public.bottle_photo_submissions where user_id = test.uid(2)) = 0
    and (select count(*) from public.account_points where user_id = test.uid(2)) = 0
    and (select count(*) from public.bottle_photo_images i
           where i.photo_path like test.uid(2) || '/%' or i.content_sha256 in (test.r_sha('e'), test.r_sha('f'))) = 0);
end $$;
rollback;
