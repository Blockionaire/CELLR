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
--    c. every fresh upload is reserved before the server stores it (avatar_file_reserve): its path is listed on the
--       same clean-up list, for the person, and the reservation is refused while their deletion runs. It is resolved
--       when the photo goes on the profile (in that transaction) or when the server has removed the file
--       (account_avatar_done). Until then, for at most 10 minutes (longer than the server's upload route may run, so
--       no upload of it can still land after that), neither the deletion nor a change of photo hands it out, and the
--       last check of 0085, which counts every file listed for the person, is not ready: the sign-in cannot go while
--       an upload of theirs is under way, also when its assignment was refused and its removal failed. An older
--       reservation is an upload that died: its path is handed out and removed like any listed file (a file that is
--       not there counts as removed). Never a file nobody knows of, and never a wait without end;
--    d. a photo replaced or taken off (by the person, or by the deletion) is listed by a trigger, in the transaction
--       that changes the profile: a server that stops before it removes the file, or two devices replacing at the same
--       moment, leave no file that no list knows. The server removes what is listed for the person and crosses it
--       off (avatar_files_listed, account_avatar_done) after each change of photo, and the deletion takes the rest.
-- 2. Merging two wines that are both wished for the same year: the extra's wish was skipped and went with the extra,
--    with its note. Now the merge is refused (wish_notes_differ) when that note has words the wish that stays does
--    not hold; empty notes and the same words merge as before. Both wines are locked, in the order of their ids, and
--    read and checked again: a wish being added to either is waited for and seen, none can be added until the merge
--    ends, and a wine deleted or changed in the meantime is "not found" or "not yours". The caller's membership is
--    read again once the wines are held, and held to the end: a member removed while the merge waited is refused,
--    one removed later waits for it. The household is held first, so that its deletion and the merge wait for each
--    other in one order. A merge is the caller's write, refused once their account deletion runs. merge_wines is
--    replaced with 0085's text and these checks; its signature, grants and settings stay.
-- No function of 0085 to 0088 is replaced except merge_wines.
set local lock_timeout = '5s';

-- ---- 1. Profile photos ---------------------------------------------------------------------------------------------
-- The clean-up list takes profile photos too. Every function of 0085 names its bucket, so none of them sees these.
alter table private.storage_deletions drop constraint storage_deletions_bucket_check;
alter table private.storage_deletions add constraint storage_deletions_bucket_check
  check (bucket in ('bottle-images', 'user-avatars'));
-- A reserved upload (avatar_file_reserve): until when it may still land in storage. Null for every other entry: a file
-- that exists, or did, and is waiting to be removed.
alter table private.storage_deletions add column if not exists reserved_until timestamptz;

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

-- A photo replaced or taken off is listed, in the same transaction: whatever happens after (the server stops before it
-- removes the file, a second device replaces it at the same moment), the file is on the clean-up list, for the person.
-- Only a photo of the server's own form ({user}/{uuid}.jpg): the files on the list are removed with the service role.
create or replace function private.list_replaced_avatar() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  insert into private.storage_deletions (bucket, path, user_id) values ('user-avatars', old.avatar_path, old.id)
  on conflict (bucket, path) do update set user_id = excluded.user_id, reserved_until = null;
  return null;
end $$;
drop trigger if exists profiles_avatar_replaced on public.profiles;
create trigger profiles_avatar_replaced after update of avatar_path on public.profiles
  for each row when (old.avatar_path is distinct from new.avatar_path
                     and old.avatar_path ~ ('^' || old.id::text || '/[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}\.jpg$'))
  execute function private.list_replaced_avatar();

-- A reserved upload that goes on the profile is resolved in the same transaction: from now on the profile names it
-- (and the trigger above lists it when it is replaced or taken off). Only after a successful update: a refused one
-- (the trigger before it) leaves the reservation for the server's removal.
create or replace function private.resolve_avatar_reservation() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  delete from private.storage_deletions q
   where q.bucket = 'user-avatars' and q.path = new.avatar_path and q.user_id = new.id and q.reserved_until is not null;
  return null;
end $$;
drop trigger if exists profiles_avatar_assigned on public.profiles;
create trigger profiles_avatar_assigned after update of avatar_path on public.profiles
  for each row when (new.avatar_path is not null and new.avatar_path is distinct from old.avatar_path)
  execute function private.resolve_avatar_reservation();

-- The deletion takes the person's profile photo: only while their deletion runs (a step was taken in the last 15
-- minutes, so every new photo is refused from now on). The profile row is locked first: an assignment under way holds
-- it, so it is waited for and its photo is the one read here. The photo goes off the profile and its file onto the
-- clean-up list, in this transaction (the trigger above lists it). Answers every profile-photo file listed for the
-- person, to remove and cross off, except an upload reserved less than 10 minutes ago: it may still land in storage, so
-- it stays listed (and the last check not ready) until the server that reserved it resolves it, or it is that old.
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
    update public.profiles x set avatar_path = null where x.id = p_user;
  end if;
  return coalesce((select array_agg(q.path order by q.path) from private.storage_deletions q
                    where q.user_id = p_user and q.bucket = 'user-avatars'
                      and (q.reserved_until is null or q.reserved_until <= clock_timestamp())), '{}');
end $$;

-- The profile-photo files listed for the person that their profile does not name: the server removes them after a
-- change of photo and crosses them off. Also what an older server left listed, or a removal that failed. Not an
-- upload reserved less than 10 minutes ago: another device may be putting it on the profile right now. Reads only.
create or replace function public.avatar_files_listed(p_user uuid) returns text[]
  language plpgsql stable security definer set search_path = '' as $$
begin
  if p_user is null then raise exception 'invalid_arguments' using errcode = '22023'; end if;
  return coalesce((select array_agg(q.path order by q.path) from private.storage_deletions q
                    where q.user_id = p_user and q.bucket = 'user-avatars'
                      and (q.reserved_until is null or q.reserved_until <= clock_timestamp())
                      and q.path is distinct from (select x.avatar_path from public.profiles x where x.id = p_user)),
                  '{}');
end $$;

-- Crosses off profile-photo files the server removed from storage (a file that was already gone counts as removed).
-- Returns how many.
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

-- Reserves a fresh profile photo of this person's before the server stores it: its path goes on the clean-up list, for
-- them, until it goes on their profile (resolve_avatar_reservation) or the server has removed it (account_avatar_done),
-- or for 10 minutes at most. Refused while their account deletion runs (0085's hold: account_deleting), so that the last
-- check waits for every reservation made before the deletion began and no later one exists. Only a fresh photo of
-- theirs ({user}/{uuid}.jpg). True when it is reserved now.
create or replace function public.avatar_file_reserve(p_user uuid, p_path text) returns boolean
  language plpgsql volatile security definer set search_path = '' set lock_timeout = '5s' as $$
declare n int;
begin
  if p_user is null or p_path is null
     or p_path !~ ('^' || p_user::text || '/[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}\.jpg$')
     or not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  perform private.refuse_while_deleting(p_user);
  insert into private.storage_deletions (bucket, path, user_id, reserved_until)
  values ('user-avatars', p_path, p_user, clock_timestamp() + interval '10 minutes')
  on conflict (bucket, path) do nothing;
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- ---- 2. Merging two wines never drops a wish's note unseen ------------------------------------------------------------
-- As 20270104000085, with these changes: refused while the caller's account deletion runs; the household, then both
-- wines, then the caller's membership are locked, and the membership is read again under them; the wishes of both
-- wines are locked, and the merge is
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
  -- 0089: a merge is the caller's write. Their account deletion's last check waits for a merge under way, and a merge
  -- once that deletion runs is refused, so the sign-in's deletion (which takes their membership and everything that
  -- names them) never meets their own merge holding the wines, wishes and membership.
  perform private.refuse_while_deleting(uid);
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
  -- The household first (0089, key share: a rename or an account deletion's claim does not wait for it). Its deletion
  -- takes it before its members and its wines, so it either waits for the merge here or is waited for before the merge
  -- holds anything. Held to the end; the merge's own rows that point at the household need it anyway.
  perform 1 from public.households x where x.id = hid for key share;
  if not found then raise exception 'not_found' using errcode = '22023'; end if;
  -- Both wines are locked (0089), in the order of their ids, so that two merges of the same two wines, in either
  -- direction, wait for each other and never deadlock. A wish being added to either right now holds its wine and
  -- finishes first, so the wishes read below are all of them; one added later waits until the merge has ended. Then
  -- both are read and checked again: one deleted in the meantime is not found, and one that changed must still pass.
  perform 1 from public.wines w where w.id in (p_source, p_target) order by w.id for update;
  -- The caller's membership, read again now that the wines are held, and held to the end (0089, key share: a change of
  -- role does not wait for it). A member removed while the merge waited is refused here; one removed from now on waits
  -- until the merge has ended. A removal under way right now is not waited for (skip locked): the merge is undone
  -- (40001, nothing changed, to be tried again), so it never waits for a member's removal while it holds the wines.
  perform 1 from public.household_members m where m.household_id = hid and m.user_id = uid
     for key share skip locked;
  if not found then
    if exists (select 1 from public.household_members m where m.household_id = hid and m.user_id = uid) then
      raise exception 'membership_changing' using errcode = '40001';
    end if;
    raise exception 'not_yours' using errcode = '42501';
  end if;
  select * into src from public.wines
   where id = p_source and (status = 'canonical' or owner_household_id = any (mine));
  select * into tgt from public.wines
   where id = p_target and (status = 'canonical' or owner_household_id = any (mine));
  if src.id is null or tgt.id is null then raise exception 'not_found' using errcode = '22023'; end if;
  if src.status <> 'provisional' or src.owner_household_id is distinct from hid then
    raise exception 'not_yours' using errcode = '42501';
  end if;
  if tgt.status = 'provisional' and tgt.owner_household_id is distinct from hid then
    raise exception 'not_yours' using errcode = '42501';
  end if;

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
  -- With both wines and all their wishes locked, the wishes cannot change until the merge ends. The extra's wishes
  -- without a counterpart are still counted, and when fewer are copied the merge is undone as a whole (40001,
  -- nothing changed, to be tried again): a guard, so that anything not foreseen here undoes the merge rather than
  -- dropping a note.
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
revoke all on function private.refuse_avatar_while_deleting(), private.list_replaced_avatar(),
  private.resolve_avatar_reservation()
  from public, anon, authenticated, service_role;
revoke all on function public.account_avatar_take(uuid), public.account_avatar_done(uuid, text[]),
  public.avatar_file_reserve(uuid, text), public.avatar_files_listed(uuid)
  from public, anon, authenticated;
grant execute on function public.account_avatar_take(uuid), public.account_avatar_done(uuid, text[]),
  public.avatar_file_reserve(uuid, text), public.avatar_files_listed(uuid)
  to service_role;
