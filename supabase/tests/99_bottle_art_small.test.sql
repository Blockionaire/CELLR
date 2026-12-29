-- The small version of a bottle picture (20270118000099): the same people see it as the picture itself, for exactly as
-- long, and its file goes with it.
begin;
\ir _api_caller.sql
create function test.sa_put(path text) returns void language sql security definer as $$
  insert into storage.objects (bucket_id, name) values ('bottle-art', path)
$$;
create function test.sa_reads(path text) returns boolean language sql as $$
  select exists (select 1 from storage.objects where bucket_id = 'bottle-art' and name = path)
$$;
create function test.sa_queued(path text) returns boolean language sql security definer as $$
  select exists (select 1 from public.bottle_art_orphans o where o.path = sa_queued.path)
$$;
grant execute on function test.sa_put(text), test.sa_reads(text), test.sa_queued(text) to public;

do $$
declare h uuid; cp uuid; cw uuid; pp uuid; pw uuid; art uuid; own uuid; plain uuid; gone text;
begin
  perform test.mk_users(2);
  perform test.as_api_caller(1); h := public.create_household('Small 1');
  perform test.as_api_caller(2); perform public.create_household('Small 2');
  perform test.su();
  insert into public.producers (name, country_code, status, origin) values ('Château Petit', 'FR', 'canonical', 'verified')
    returning id into cp;
  insert into public.wines (producer_id, name, wine_type, status, origin) values (cp, 'Grand Vin', 'red', 'canonical', 'verified')
    returning id into cw;
  perform test.as_api_caller(1);
  insert into public.producers (name, owner_household_id) values ('Maison', h) returning id into pp;
  insert into public.wines (producer_id, name, wine_type, owner_household_id) values (pp, 'Cuvée', 'white', h) returning id into pw;

  perform test.su();
  perform test.rec('the bucket takes WebP as well, and is as private and as limited as before',
    (select not public and file_size_limit = 5242880
        and allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp']
       from storage.buckets where id = 'bottle-art'));

  perform test.as_service();
  perform test.sa_put(cw || '/a.png'); perform test.sa_put(cw || '/a-small.webp');
  perform test.sa_put(pw || '/b.png'); perform test.sa_put(pw || '/b-small.webp');
  art := public.admin_add_bottle_art(cw, cw || '/a.png', 'image/png', 600, 1800, null, null);
  own := public.admin_add_bottle_art(pw, pw || '/b.png', 'image/png', 600, 1800, null, null);
  perform test.rec('a picture starts without a small version',
    (select count(*) from public.wine_bottle_art where id in (art, own) and small_path is null) = 2);
  update public.wine_bottle_art set small_path = cw || '/a-small.webp' where id = art;
  update public.wine_bottle_art set small_path = pw || '/b-small.webp' where id = own;
  perform test.rec('the server records it',
    (select count(*) from public.wine_bottle_art where id in (art, own) and small_path is not null) = 2);
  perform test.rec('...only in the folder of its own wine, never as the picture itself, and once',
    test.denied(format('update public.wine_bottle_art set small_path = %L where id = %L', pw || '/x.webp', art))
    and test.denied(format('update public.wine_bottle_art set small_path = path where id = %L', art))
    and test.denied(format('insert into public.wine_bottle_art (wine_id, path, small_path, content_type, width, height) values (%L, %L, %L, ''image/png'', 100, 100)',
                           cw, cw || '/c.png', cw || '/a-small.webp')));

  perform test.as_api_caller(1);
  perform test.rec('of a draft nobody reads the small one either',
    not test.sa_reads(cw || '/a-small.webp') and not test.sa_reads(pw || '/b-small.webp'));
  perform test.as_service();
  perform public.admin_publish_bottle_art(art, null, null);
  perform public.admin_publish_bottle_art(own, null, null);
  perform test.as_api_caller(1);
  perform test.rec('published, the household reads both files of both pictures, and where they are',
    test.sa_reads(cw || '/a.png') and test.sa_reads(cw || '/a-small.webp')
    and test.sa_reads(pw || '/b.png') and test.sa_reads(pw || '/b-small.webp')
    and (select a.small_path from public.wine_bottle_art a where a.id = own) = pw || '/b-small.webp');
  perform test.rec('...and cannot change or make one',
    test.denied(format('update public.wine_bottle_art set small_path = null where id = %L', own)));
  perform test.as_api_caller(2);
  perform test.rec('another household reads the shared one only',
    test.sa_reads(cw || '/a-small.webp') and not test.sa_reads(pw || '/b-small.webp')
    and not exists (select 1 from public.wine_bottle_art a where a.id = own));
  perform test.su();
  perform test.rec('who is not signed in cannot even ask',
    not has_function_privilege('anon', 'private.may_read_bottle_art(text)', 'execute')
    and not has_column_privilege('anon', 'public.wine_bottle_art', 'small_path', 'select'));

  perform test.as_service();
  perform public.admin_unpublish_bottle_art(art);
  perform test.as_api_caller(2);
  perform test.rec('taken off, the small one is as unreadable as the picture',
    not test.sa_reads(cw || '/a.png') and not test.sa_reads(cw || '/a-small.webp'));

  perform test.as_service();
  gone := public.admin_remove_bottle_art(art);
  perform test.rec('removing a picture hands back its own path, as before, and queues both files',
    gone = cw || '/a.png' and test.sa_queued(cw || '/a.png') and test.sa_queued(cw || '/a-small.webp'));
  plain := public.admin_add_bottle_art(cw, cw || '/d.png', 'image/png', 600, 1800, null, null);
  perform public.admin_remove_bottle_art(plain);
  perform test.rec('...and one without a small version queues only itself', test.sa_queued(cw || '/d.png'));
  perform test.su();
  delete from public.households where id = h;
  perform test.rec('with its household, both files of its picture are queued',
    not exists (select 1 from public.wine_bottle_art where id = own)
    and test.sa_queued(pw || '/b.png') and test.sa_queued(pw || '/b-small.webp'));
end $$;
rollback;
