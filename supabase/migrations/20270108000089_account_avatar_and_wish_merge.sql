-- Two gaps of account deletion that are older than 0085, closed: EXPAND. Additive only: the server live before this
-- release calls nothing added here and keeps working unchanged; what changes for it is that a new profile photo is
-- refused while its owner's deletion runs, and that a merge that would lose a wish's note is refused. Apply after
-- 0088, before the server of the same pull request is deployed (docs/MIGRATIONS.md, "Release 0089").
--
-- 1. A profile photo assigned while its owner's account is being deleted. The server used to remove the photo the
--    profile named and then delete the sign-in; a second device could put a new photo on the profile in between, and
--    nothing looked at it again: its file stayed, with nothing pointing to it. Now:
--    a. a new photo is refused while the deletion runs (the 0085 hold: a shared lock, and the lease);
--    b. the deletion takes the photo through the database (account_avatar_take): it waits for an assignment under
--       way (that holds the profile row), clears the profile's photo and lists its file on the durable clean-up list
--       of 0085 (private.storage_deletions, now also for the bucket user-avatars) in one transaction. The server
--       removes the files and crosses them off (account_avatar_done); the last check of 0085 already counts every
--       file still listed for the person, so the sign-in goes only when they are gone;
--    c. an upload whose assignment is refused or fails, and that the server then could not remove, is listed too
--       (avatar_file_unassigned): never a file nobody knows of.
-- 2. Merging two wines that are both wished for the same year: the extra's wish was skipped and went with the extra,
--    with its note. Now the merge is refused (wish_notes_differ) when that note has words the wish that stays does
--    not hold; empty notes and the same words merge as before. A wish added to either wine at the moment of the
--    merge is waited for, or undoes the merge (40001, to be tried again). merge_wines is replaced with 0085's text and
--    these checks; its signature, grants and settings stay.
-- No function of 0085 to 0088 is replaced except merge_wines.
set local lock_timeout = '5s';

-- ---- 1. Profile photos ---------------------------------------------------------------------------------------------
-- The clean-up list takes profile photos too. Every function of 0085 names its bucket, so none of them sees these.
alter table private.storage_deletions drop constraint storage_deletions_bucket_check;
alter table private.storage_deletions add constraint storage_deletions_bucket_check
  check (bucket in ('bottle-images', 'user-avatars'));

-- A new photo on a profile is refused while that person's account deletion runs (removing one is always allowed).
-- The update holds the profile row; the shared hold makes the last check wait for it.
create or replace function private.refuse_avatar_while_deleting() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  perform private.refuse_while_deleting(new.id);
  return new;
end $$;
drop trigger if exists profiles_avatar_while_deleting on public.profiles;
create trigger profiles_avatar_while_deleting before update of avatar_path on public.profiles
  for each row when (new.avatar_path is not null and new.avatar_path is distinct from old.avatar_path)
  execute function private.refuse_avatar_while_deleting();

-- The deletion takes the person's profile photo: only while their deletion runs (a step was taken in the last 15
-- minutes, so every new photo is refused from now on). The profile row is locked first: an assignment under way holds
-- it, so it is waited for and its photo is the one read here. The photo goes off the profile and its file onto the
-- clean-up list, in this transaction. Answers every profile-photo file listed for the person, to remove and cross off.
create or replace function public.account_avatar_take(p_user uuid) returns text[]
  language plpgsql volatile security definer set search_path = '' set lock_timeout = '5s' as $$
declare p text;
begin
  if p_user is null or not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  select x.avatar_path into p from public.profiles x where x.id = p_user for update;
  if not private.account_deleting(p_user) then
    raise exception 'account_not_deleting' using errcode = 'P0001';
  end if;
  if p is not null then
    insert into private.storage_deletions (bucket, path, user_id) values ('user-avatars', p, p_user)
    on conflict (bucket, path) do update set user_id = excluded.user_id;
    update public.profiles x set avatar_path = null where x.id = p_user;
  end if;
  return coalesce((select array_agg(q.path order by q.path) from private.storage_deletions q
                    where q.user_id = p_user and q.bucket = 'user-avatars'), '{}');
end $$;

-- Crosses off profile-photo files the server removed from storage. Returns how many.
create or replace function public.account_avatar_done(p_user uuid, p_paths text[]) returns int
  language plpgsql volatile security definer set search_path = '' set lock_timeout = '5s' as $$
declare n int;
begin
  if p_user is null then raise exception 'invalid_arguments' using errcode = '22023'; end if;
  delete from private.storage_deletions q
   where q.user_id = p_user and q.bucket = 'user-avatars' and q.path = any (coalesce(p_paths, '{}'));
  get diagnostics n = row_count;
  return n;
end $$;

-- A profile photo the server uploaded for this person but could not put on their profile (refused, or failed) and
-- could not remove either: listed, so that it is removed with their account at the latest. Only a fresh photo of
-- theirs ({user}/{uuid}.jpg) that their profile does not name. True when it is listed.
create or replace function public.avatar_file_unassigned(p_user uuid, p_path text) returns boolean
  language plpgsql volatile security definer set search_path = '' set lock_timeout = '5s' as $$
begin
  if p_user is null or p_path is null
     or p_path !~ ('^' || p_user::text || '/[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}\.jpg$') then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  if exists (select 1 from public.profiles x where x.id = p_user and x.avatar_path = p_path) then
    return false;
  end if;
  insert into private.storage_deletions (bucket, path, user_id) values ('user-avatars', p_path, p_user)
  on conflict (bucket, path) do nothing;
  return true;
end $$;

-- ---- 2. Merging two wines never drops a wish's note unseen ------------------------------------------------------------
-- As 20270104000085, with these changes: the extra is locked; the wishes of both wines are locked, and the merge is
-- refused when a wish of the extra would go while its note holds words the other wine's wish for that year does not;
-- and when a wish added to the other wine at that moment keeps one of the extra's wishes from being copied, the merge
-- is undone (40001), to be tried again. Same signature and grants (create or replace keeps them).
create or replace function public.merge_wines(p_source uuid, p_target uuid) returns int
  language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  mine uuid[];
  src public.wines;
  tgt public.wines;
  hid uuid;
  sv record;
  tv uuid;
  moved int := 0;
  n int;
  uncopied int;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_source is null or p_target is null or p_source = p_target then
    raise exception 'invalid_merge' using errcode = '22023';
  end if;
  mine := private.my_household_ids();

  -- Only wines the caller may see: the shared catalogue, or their own households'. Anything else is not there.
  select * into src from public.wines
   where id = p_source and (status = 'canonical' or owner_household_id = any (mine));
  select * into tgt from public.wines
   where id = p_target and (status = 'canonical' or owner_household_id = any (mine));
  if src.id is null or tgt.id is null then raise exception 'not_found' using errcode = '22023'; end if;

  -- The extra must be the caller's own household's (so also never the shared catalogue).
  hid := src.owner_household_id;
  if src.status <> 'provisional' or hid is null or not (hid = any (mine)) then
    raise exception 'not_yours' using errcode = '42501';
  end if;
  -- Two private wines of different households cannot be joined.
  if tgt.status = 'provisional' and tgt.owner_household_id is distinct from hid then
    raise exception 'not_yours' using errcode = '42501';
  end if;
  -- The extra itself is locked (0089): a wish being added to it right now finishes first and is seen below, and one
  -- added later waits and then finds the extra gone. Without this, such a wish went with the extra, note and all.
  perform 1 from public.wines w where w.id = p_source for update;

  for sv in select id, year from public.wine_vintages where wine_id = p_source loop
    select id into tv from public.wine_vintages where wine_id = p_target and year is not distinct from sv.year;
    if tv is null then
      insert into public.wine_vintages (wine_id, year) values (p_target, sv.year) returning id into tv;
    end if;

    update public.bottles set vintage_id = tv where household_id = hid and vintage_id = sv.id;
    get diagnostics n = row_count;
    moved := moved + n;

    update public.tastings set vintage_id = tv where household_id = hid and vintage_id = sv.id;

    -- The profile and the household's own value: kept for the target unless it already has its own.
    insert into public.vintage_insights (household_id, vintage_id, output, model, generated_at, my_value_cents)
      select household_id, tv, output, model, generated_at, my_value_cents
        from public.vintage_insights where household_id = hid and vintage_id = sv.id
      on conflict (household_id, vintage_id) do nothing;
    delete from public.vintage_insights where household_id = hid and vintage_id = sv.id;
  end loop;

  -- Wishes and favourites follow the wine. A wish copied keeps who wrote its note (0085): the wishes of both wines are
  -- locked first, in the order of their ids as an account deletion locks them, so the copy reads each note as it is
  -- now. A wish of the extra for a year the other wine is already wished for is not copied, and goes with the extra:
  -- when its note has words that the wish that stays does not hold, the merge is refused (0089), never a note lost
  -- unseen and never two people's words joined. An empty note, or the same words, merge as before.
  perform 1 from public.wishlist_items where household_id = hid and wine_id in (p_source, p_target) order by id for update;
  -- The other wine's wishes that are not there yet cannot be locked: one being added to it right now, for a year the
  -- extra is wished for, is not seen by the check below, and the copy then waits for it and skips the extra's wish.
  -- So the extra's wishes without a counterpart are counted first, before the check: a wish of the other wine that
  -- is there by the count is seen by the check too, and when fewer are copied than counted the merge is undone as a
  -- whole (40001, nothing changed); trying again sees the new wish and gives the right answer (0089). The extra's own
  -- wishes cannot change in between: they are locked, and a new one waits for the extra's lock above.
  select count(*) into uncopied from public.wishlist_items s
   where s.household_id = hid and s.wine_id = p_source
     and not exists (select 1 from public.wishlist_items t
                      where t.household_id = s.household_id and t.wine_id = p_target
                        and coalesce(t.year, 0) = coalesce(s.year, 0));
  if exists (select 1 from public.wishlist_items s
               join public.wishlist_items t
                 on t.household_id = s.household_id and t.wine_id = p_target
                and coalesce(t.year, 0) = coalesce(s.year, 0)
              where s.household_id = hid and s.wine_id = p_source
                and coalesce(btrim(s.note), '') <> ''
                and coalesce(btrim(s.note), '') <> coalesce(btrim(t.note), '')) then
    raise exception 'wish_notes_differ' using errcode = 'P0001';
  end if;
  perform pg_catalog.set_config('cellr.copied_note', 'on', true);
  insert into public.wishlist_items (household_id, wine_id, year, note, max_price_cents, added_by, note_by)
    select household_id, p_target, year, note, max_price_cents, added_by, note_by
      from public.wishlist_items where household_id = hid and wine_id = p_source
    on conflict do nothing;
  get diagnostics n = row_count;
  perform pg_catalog.set_config('cellr.copied_note', '', true);
  if n < uncopied then
    raise exception 'merge_wishes_changed' using errcode = '40001';
  end if;
  insert into public.favorites (user_id, wine_id)
    select f.user_id, p_target from public.favorites f
     where f.wine_id = p_source and f.user_id in (select user_id from public.household_members where household_id = hid)
    on conflict do nothing;

  -- R-27: where the extra's data came from follows it. An active origin the target already holds stays one row; the
  -- extra's is then kept as history (unlinked, by the person merging), never lost.
  update public.wine_record_origins o
     set unlinked_at = now(), unlinked_by = uid
   where o.wine_id = p_source and o.household_id = hid and o.unlinked_at is null
     and exists (select 1 from public.wine_record_origins t
                  where t.wine_id = p_target and t.household_id = o.household_id
                    and t.provider_id = o.provider_id and t.external_id = o.external_id
                    and t.unlinked_at is null);
  update public.wine_record_origins set wine_id = p_target where wine_id = p_source and household_id = hid;

  -- Nothing of this household's is left on the extra: it goes (its vintages, wishes and stars with it).
  delete from public.wines where id = p_source;
  return moved;
end $$;

-- ---- 3. Privileges --------------------------------------------------------------------------------------------------
revoke all on function private.refuse_avatar_while_deleting() from public, anon, authenticated, service_role;
revoke all on function public.account_avatar_take(uuid), public.account_avatar_done(uuid, text[]),
  public.avatar_file_unassigned(uuid, text)
  from public, anon, authenticated;
grant execute on function public.account_avatar_take(uuid), public.account_avatar_done(uuid, text[]),
  public.avatar_file_unassigned(uuid, text)
  to service_role;
