-- Folders for the wishlist. A household makes folders with names of its own ("For the summer", "Presents"), and a wish is in
-- one of them or in none. Folders are shared by the household, as the wishes and the cellar are: every member sees, makes,
-- renames and deletes them and moves wishes. Deleting a folder never deletes a wish.
--
-- Added: the table wish_folders, the column wishlist_items.folder_id (empty for every wish there is), a trigger function
-- and the rights below. Replaced: merge_wines, with 0096's text and the parts marked 0102; same signature, answer, settings
-- and grants. No row is changed by applying this. The server and the apps from before work with it as they are: they never
-- name the column, and a wish they add is in no folder (docs/MIGRATIONS.md, "Release 0102").
--
-- After 0096: its merge_wines is the one replaced here. NOT approved to be applied anywhere yet.
-- Waiting for a lock is bounded: a busy database aborts the step cleanly, to be retried.
set local lock_timeout = '5s';

-- ---- 1. The folders -------------------------------------------------------------------------------------------------
create table public.wish_folders (
  id           uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households on delete cascade,
  -- One line, as typed but without spaces around it. Two checks, not one: "between … and …" beside another "and" is
  -- re-parsed flat after a dump, which a restore rehearsal flags (as in 0052).
  name         text not null check (char_length(name) between 1 and 60)
                             check (name = btrim(name) and name !~ '[[:cntrl:]]'),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  -- what a wish refers to: the folder and its household together, so a wish is never in another household's folder
  constraint wish_folders_household_id_id_key unique (household_id, id)
);
-- Who made a folder is not kept: it is the household's, like a place, and nothing on the screen says it.
-- A name once per household, whatever its capitals.
create unique index wish_folders_name_unique on public.wish_folders (household_id, lower(name));

create trigger wish_folders_updated before update on public.wish_folders
  for each row execute function private.set_updated_at();
create trigger wish_folders_household_immutable before update on public.wish_folders
  for each row execute function private.forbid_change('household_id');

-- At most 50 folders per household. The household's row is held while they are counted, so two folders made at once cannot
-- pass 50 together; nothing that only refers to the household waits for it (no key update). After the insert, so that the
-- policy below has already refused whoever is not a member: they hold nothing, and are not told that a list is full.
create function private.wish_folders_limit() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.households h where h.id = new.household_id for no key update;
  if (select count(*) from public.wish_folders f where f.household_id = new.household_id) > 50 then
    raise exception 'wish_folders_full' using errcode = 'P0001';
  end if;
  return null;
end $$;
revoke all on function private.wish_folders_limit() from public, anon, authenticated, service_role;
create trigger wish_folders_limit after insert on public.wish_folders
  for each row execute function private.wish_folders_limit();

-- ---- 2. A wish is in one folder, or in none ----------------------------------------------------------------------------
alter table public.wishlist_items add column folder_id uuid;
-- Both columns: a folder of another household is refused, exactly as one that does not exist. When the folder goes only
-- folder_id is emptied, never the household.
alter table public.wishlist_items add constraint wishlist_items_folder_fkey
  foreign key (household_id, folder_id) references public.wish_folders (household_id, id)
  on delete set null (folder_id);
create index wishlist_items_folder_idx on public.wishlist_items (household_id, folder_id) where folder_id is not null;

-- ---- 3. Who may do what ----------------------------------------------------------------------------------------------
alter table public.wish_folders enable row level security;
create policy wish_folders_select on public.wish_folders for select to authenticated
  using (household_id = any (((select private.my_household_ids()))::uuid[]));
create policy wish_folders_insert on public.wish_folders for insert to authenticated
  with check (household_id = any (((select private.my_household_ids()))::uuid[]));
create policy wish_folders_update on public.wish_folders for update to authenticated
  using (household_id = any (((select private.my_household_ids()))::uuid[]))
  with check (household_id = any (((select private.my_household_ids()))::uuid[]));
create policy wish_folders_delete on public.wish_folders for delete to authenticated
  using (household_id = any (((select private.my_household_ids()))::uuid[]));

revoke all on public.wish_folders from public, anon, authenticated;
grant select, delete on public.wish_folders to authenticated;
grant insert (household_id, name) on public.wish_folders to authenticated;
grant update (name) on public.wish_folders to authenticated;
grant all on public.wish_folders to service_role;
-- The wishes' own policies (0009) hold for the new column as well.
grant insert (folder_id), update (folder_id) on public.wishlist_items to authenticated;

-- ---- 4. Merging two wines keeps the folders ----------------------------------------------------------------------------
-- 0096's text. Marked 0102: the folders are held before the wishes, a wish copied to the wine that stays keeps its folder,
-- and of two wishes for the same year the one that stays gets the extra's folder when it is in none.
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
  one uuid;
  k uuid;
  shared uuid;
  held bigint[];
  lock_key bigint;
  active constant text[] := array['pending', 'approved', 'used'];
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
  -- 0096: sending a bottle photo and taking one back hold one lock per person and wine identity (0061, 0074), and take rows
  -- only after it. The merge takes the same locks before any row, always in the same order: of everyone in the household
  -- (only they can send one of the extra) and of whoever sent one of it before, for the identities of both wines.
  select coalesce(array_agg(distinct pg_catalog.hashtextextended('bottle_photo:' || u.id::text || ':' || i.key::text, 0)), '{}')
    into held
    from (select m.user_id as id from public.household_members m where m.household_id = hid
          union
          select s.user_id from public.bottle_photo_submissions s where s.source_wine_id = p_source) u
   cross join (values (private.bottle_photo_key(p_source)), (private.bottle_photo_key(p_target))) as i(key)
   where i.key is not null;
  for lock_key in select x from unnest(held) as x order by x loop
    perform pg_catalog.pg_advisory_xact_lock(lock_key);
  end loop;
  -- 0096: first the years and then the grapes of the wines, each wine in the order of the ids, and only then the wines.
  -- Someone correcting a year, its alcohol or the grapes holds only that row, not the wine: they are waited for here, so
  -- that what they save is what the merge reads. Before the wines, as a bottle, tasting, value or price being added takes
  -- its year and then its wine (0074). The extra's rows go, so nobody may hold on to them (for update). The target's stay
  -- and are only kept from being edited (for no key update): rows that point at them are added meanwhile as always. Of a
  -- catalogue wine nothing is taken here, since the merge writes neither its alcohol nor its grapes.
  -- A write that takes the wine first and one of its years later (bottles of two years of the extra added in one go) can
  -- still meet a merge head-on. The database then undoes one of the two whole (40P01), and trying again works. A bottle
  -- photo sent in would be one too, but waits at the lock above.
  -- Before those, what else a check below or the merge itself is about: the extra's own pictures and then the photos sent of
  -- it (the order in which a picture is published and an account deletion takes them, 0085), the links to catalogue wines
  -- (a reviewer holds the photo, then the link, then the wines), and its tastings (publishing a review holds its tasting,
  -- then the wine the review is about).
  -- Twice: what was added while the wines were waited for is seen the second time.
  for look in 1..2 loop
    perform 1 from public.wine_bottle_art a where a.wine_id = p_source order by a.id for update;
    perform 1 from public.bottle_photo_submissions s where s.source_wine_id = p_source order by s.id for update;
    perform 1 from public.wine_links l where l.source_wine_id in (p_source, p_target) order by l.source_wine_id for update;
    perform 1 from public.tastings t where t.vintage_id in (select v.id from public.wine_vintages v where v.wine_id = p_source)
      order by t.id for update;
    foreach one in array array[least(p_source, p_target), greatest(p_source, p_target)] loop
      if one = p_source then
        perform 1 from public.wine_vintages v where v.wine_id = one order by v.id for update;
      elsif tgt.status = 'provisional' then
        perform 1 from public.wine_vintages v where v.wine_id = one order by v.id for no key update;
      end if;
    end loop;
    foreach one in array array[least(p_source, p_target), greatest(p_source, p_target)] loop
      if one = p_source then
        perform 1 from public.wine_grapes g where g.wine_id = one order by g.grape_id for update;
      elsif tgt.status = 'provisional' then
        perform 1 from public.wine_grapes g where g.wine_id = one order by g.grape_id for no key update;
      end if;
    end loop;
    exit when look = 2;
    -- Both wines are locked (0089), in the order of their ids, so that two merges of the same two wines, in either
    -- direction, wait for each other and never deadlock. A wish being added to either right now holds its wine and
    -- finishes first, so the wishes read below are all of them; one added later waits until the merge has ended. Then
    -- both are read and checked again: one deleted in the meantime is not found, and one that changed must still pass.
    perform 1 from public.wines w where w.id in (p_source, p_target) order by w.id for update;
  end loop;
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

  -- 0096: another person's published review goes when its tasting moves (0052), and its words are theirs: refused. The
  -- caller's own gives way, as the screen says before.
  if exists (select 1 from public.community_reviews r
               join public.tastings t on t.id = r.tasting_id
               join public.wine_vintages v on v.id = t.vintage_id
              where v.wine_id = p_source and r.status = 'published' and r.user_id <> uid) then
    raise exception 'merge_review_of_other' using errcode = 'P0001';
  end if;

  -- 0096: one active photo contribution per person and wine identity, as sending one demands. The identity of the wine that
  -- stays is read again, now that its link is held: when it is not one of those locked above, the merge is undone (40001,
  -- nothing changed, to be tried again).
  k := private.bottle_photo_key(p_target);
  if exists (select 1 from public.bottle_photo_submissions s
              where s.source_wine_id = p_source and s.status = any (active)
                and pg_catalog.hashtextextended('bottle_photo:' || s.user_id::text || ':' || k::text, 0) <> all (held)) then
    raise exception 'merge_photos_changed' using errcode = '40001';
  end if;
  if exists (select 1 from public.bottle_photo_submissions s
               join public.bottle_photo_submissions o on o.user_id = s.user_id and o.id <> s.id and o.status = any (active)
              where s.source_wine_id = p_source and s.status = any (active)
                and (o.source_wine_id = p_source
                     or o.canonical_wine_id in (k, s.canonical_wine_id)
                     or private.bottle_photo_key(o.source_wine_id) in (k, s.canonical_wine_id))) then
    raise exception 'merge_photos_twice' using errcode = 'P0001';
  end if;
  -- 0096: a photo somebody reviewed keeps the identity it was reviewed as. The catalogue wine that the wine that stays is,
  -- or is verified to be, may not contradict the one chosen in the review, nor what the extra was verified to be or not to
  -- be. A photo that nobody reviewed yet is judged by its reviewer.
  shared := case when tgt.status = 'canonical' then p_target else private.bottle_art_mapping(p_target) end;
  if exists (select 1 from public.bottle_photo_submissions s
              where s.source_wine_id = p_source and (s.status <> 'pending' or s.reviewed_at is not null)
                and (s.canonical_wine_id <> shared
                     or (s.canonical_wine_id is not null and private.link_contradicts(p_target, s.canonical_wine_id))
                     or (shared is not null and (private.link_contradicts(p_source, shared)
                                                 or private.bottle_art_mapping(p_source) <> shared)))) then
    raise exception 'merge_photo_other_wine' using errcode = 'P0001';
  end if;

  -- 0096: an answer being paid for right now would arrive for a wine that is gone. The years are held, so no new claim
  -- begins; one being taken over is waited for. A claim ends by itself within five minutes (0087).
  perform 1 from private.ai_spend_claims c where c.vintage_id in (select v.id from public.wine_vintages v where v.wine_id = p_source)
    order by c.household_id, c.vintage_id, c.kind for update;
  if exists (select 1 from private.ai_spend_claims c join public.wine_vintages v on v.id = c.vintage_id
              where v.wine_id = p_source and c.expires_at > clock_timestamp()) then
    raise exception 'merge_lookup_running' using errcode = 'P0001';
  end if;

  -- 0096: the grapes, with their shares, when the wine that stays has none. One that has any keeps its own: never a mix of
  -- two compositions. The shared catalogue is nobody's to fill from a household's wine. The grapes
  -- that are here are held, so none is changed or taken off now. One gap is left: a grape being added to the target at
  -- this very moment, written but not yet checked against its wine, cannot be seen or waited for. It is there beside the
  -- copied ones afterwards, and can be taken off by hand.
  if tgt.status = 'provisional' and not exists (select 1 from public.wine_grapes g where g.wine_id = p_target) then
    insert into public.wine_grapes (wine_id, grape_id, pct)
      select p_target, g.grape_id, g.pct from public.wine_grapes g where g.wine_id = p_source;
  end if;

  for sv in select id, year, abv from public.wine_vintages where wine_id = p_source loop
    -- 0096 (for key share, as every row put on it below takes it): a year of the target being corrected right now is
    -- waited for, and is then no longer the one looked for.
    select id into tv from public.wine_vintages where wine_id = p_target and year is not distinct from sv.year
       for key share;
    if tv is null then
      insert into public.wine_vintages (wine_id, year) values (p_target, sv.year) returning id into tv;
    end if;
    -- 0096: its alcohol, where the wine that stays (not the shared catalogue's) has none for that year.
    if tgt.status = 'provisional' and sv.abv is not null then
      update public.wine_vintages v set abv = sv.abv where v.id = tv and v.abv is null;
    end if;

    update public.bottles set vintage_id = tv where household_id = hid and vintage_id = sv.id;
    get diagnostics n = row_count;
    moved := moved + n;

    update public.tastings set vintage_id = tv where household_id = hid and vintage_id = sv.id;

    -- The profile and the household's own value, each by itself (0096): the target's stays where it has one, and the
    -- extra's fills what is empty. (Before, a target with only a profile lost the extra's own value, and the other way
    -- round.) Taken out and put in by one statement, so a value being saved on the extra right now is waited for.
    with gone as (
      delete from public.vintage_insights where household_id = hid and vintage_id = sv.id
      returning household_id, output, model, generated_at, my_value_cents, cache_result, cache_checked_at)
    insert into public.vintage_insights as kept
           (household_id, vintage_id, output, model, generated_at, my_value_cents, cache_result, cache_checked_at)
      select household_id, tv, output, model, generated_at, my_value_cents, cache_result, cache_checked_at from gone
      on conflict (household_id, vintage_id) do update
         set my_value_cents   = coalesce(kept.my_value_cents, excluded.my_value_cents),
             output           = coalesce(kept.output, excluded.output),
             model            = case when kept.output is null then excluded.model            else kept.model            end,
             generated_at     = case when kept.output is null then excluded.generated_at     else kept.generated_at     end,
             cache_result     = case when kept.output is null then excluded.cache_result     else kept.cache_result     end,
             cache_checked_at = case when kept.output is null then excluded.cache_checked_at else kept.cache_checked_at end;

    -- 0096: every price looked up for that year stays, as it was found (its date, pages and bottle size with it): one
    -- history of both wines. A price being saved for the extra right now holds its wine and is waited for above.
    update public.vintage_valuations set vintage_id = tv where household_id = hid and vintage_id = sv.id;

    -- 0096: who was already reminded of this year is not reminded again.
    insert into public.drink_notices (user_id, vintage_id, kind, sent_at)
      select d.user_id, tv, d.kind, d.sent_at
        from public.drink_notices d
        join public.household_members m on m.household_id = hid and m.user_id = d.user_id
       where d.vintage_id = sv.id
      on conflict (user_id, vintage_id, kind) do nothing;

    -- 0096: a bottle photo sent for the extra is one of the wine that stays (below: the wine; here: its year).
    update public.bottle_photo_submissions set source_vintage_id = tv where source_vintage_id = sv.id;
  end loop;

  -- 0096: so its sender still sees it there, can take it back, and is not asked for it again. A catalogue wine is itself
  -- the wine the picture is for, as when it is sent for one, unless a reviewer already chose another.
  update public.bottle_photo_submissions
     set source_wine_id = p_target,
         canonical_wine_id = coalesce(canonical_wine_id, case when tgt.status = 'canonical' then p_target end)
   where source_wine_id = p_source;

  -- Wishes and favourites follow the wine. A wish copied keeps who wrote its note (0085): the wishes of both wines are
  -- locked first, in the order of their ids as an account deletion locks them, so the copy reads each note as it is
  -- now. A wish of the extra for a year the other wine is already wished for is not copied, and goes with the extra:
  -- when its note has words that the wish that stays does not hold, the merge is refused (0089), never a note lost
  -- unseen and never two people's words joined. An empty note, or the same words, merge as before.
  -- 0102: the household's folders before the wishes, kept from being deleted until the merge ends. Deleting a folder takes
  -- the folder and then its wishes, so it either is waited for here, before the merge holds a wish, or waits for the merge.
  perform 1 from public.wish_folders f where f.household_id = hid order by f.id for key share;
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
  -- 0096: of two wishes for the same year the one that stays gets the extra's highest price when it has none.
  -- 0102: and the extra's folder when it is in none. In another folder it stays there: a wish is in one folder.
  update public.wishlist_items t
     set max_price_cents = coalesce(t.max_price_cents, s.max_price_cents),
         folder_id = coalesce(t.folder_id, s.folder_id)
    from public.wishlist_items s
   where s.household_id = hid and s.wine_id = p_source
     and t.household_id = hid and t.wine_id = p_target and coalesce(t.year, 0) = coalesce(s.year, 0)
     and ((t.max_price_cents is null and s.max_price_cents is not null)
          or (t.folder_id is null and s.folder_id is not null));
  perform pg_catalog.set_config('cellr.copied_note', 'on', true);
  -- 0102: a wish copied stays in its folder.
  insert into public.wishlist_items (household_id, wine_id, year, note, max_price_cents, added_by, note_by, folder_id)
    select household_id, p_target, year, note, max_price_cents, added_by, note_by, folder_id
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
