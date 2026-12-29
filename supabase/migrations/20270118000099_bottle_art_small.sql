-- A small version of a finished bottle picture, for lists and for the copy a phone keeps (docs/MIGRATIONS.md, "Release
-- 0099"). Additive: one empty column, two functions that treat it as they treat the picture itself, and one file type
-- more in the pictures' bucket. No row and no file changes; until the server stores a small version, everything is as
-- before.
--
-- The server makes the small version once, when an admin uploads the picture, and keeps it beside the original under
-- the same folder (<wine id>/…). It is the same picture for the same people: whoever may see the one may see the other,
-- never longer and never sooner, and the two files go together.

-- a busy table: give up and leave everything as it was, rather than hold up those who read it
set local lock_timeout = '5s';

alter table public.wine_bottle_art add column small_path text;
-- in its own wine's folder, like the picture itself, and a file of its own
alter table public.wine_bottle_art add constraint wine_bottle_art_small_check
  check (small_path like wine_id::text || '/%' and small_path <> path);
create unique index wine_bottle_art_small_path_key on public.wine_bottle_art (small_path);
-- a signed-in person reads it like the other columns the server serves the file by; row security is unchanged
grant select (small_path) on public.wine_bottle_art to authenticated;

-- Who may read a file of the bucket: as before (20261105000028, 20261109000032), for either of a picture's two files.
create or replace function private.may_read_bottle_art(p_path text) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.wine_bottle_art a join public.wines w on w.id = a.wine_id
     where (a.path = p_path or a.small_path = p_path) and a.published_at is not null
       and (w.status = 'canonical' or w.owner_household_id = any (private.my_household_ids())))
$$;
revoke all on function private.may_read_bottle_art(text) from public, anon;
grant execute on function private.may_read_bottle_art(text) to authenticated;

-- A picture that is gone, whoever or whatever deleted it, leaves both its files on the list the server clears.
create or replace function private.queue_bottle_art_file() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  insert into public.bottle_art_orphans (path)
  select f from unnest(array[old.path, old.small_path]) f where f is not null
  on conflict do nothing;
  return old;
end $$;
revoke all on function private.queue_bottle_art_file() from public, anon, authenticated;

-- WebP: small, and with the transparency these pictures need. The size limit and the bucket's privacy stay as they are.
update storage.buckets
   set allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp']
 where id = 'bottle-art';
