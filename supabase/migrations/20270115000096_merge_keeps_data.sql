-- Merging two wines keeps what the household knows about the wine that goes. merge_wines is replaced with 0089's text and
-- the parts marked 0096: same signature, answer, refusals, settings and grants; it takes two more kinds of rows before it
-- begins (years and grapes). No table, column, trigger, policy or right changes, and no row is changed by applying this.
-- The server and the apps from before work with it as they are, and the ones after it work with 0089's
-- (docs/MIGRATIONS.md, "Release 0096").
--
-- "The extra" is the wine that goes, always the household's own; "the target" the one that stays: the household's own, or
-- one of the shared catalogue. Every table that points at a wine or a vintage, and what a merge does with it:
--
-- Moved, as before:      bottles (with their photos and occasions), tastings, favorites, wine_record_origins.
-- Combined, as before:   wine_vintages (by year), wishlist_items (refused when the notes differ).
-- LOST BY MISTAKE until now, and kept from here on:
--   wine_grapes               to a target of the household without grapes; one with grapes keeps its own, never a mix
--   wine_vintages.abv         to a year of the household's target that has none
--   vintage_valuations        every price looked up, with its date and pages: one history of both
--   vintage_insights          the own value and the profile each fill what is empty; before, any row of the target's won whole
--   wishlist_items.max_price_cents   to the wish for the same year that stays, when it has none
--   drink_notices             a person already reminded is not reminded again
--   bottle_photo_submissions  the photo stays with the wine: its sender sees it, can take it back, and does not send it twice
-- Lost ON PURPOSE, unchanged:
--   valuation_misses          a year whose price lookup found nothing waits 14 days for the next one. That is about the
--                             question asked, with the extra's name in it (0090): under the target's name it is another
--                             question, which does not wait
--   private.ai_spend_claims, private.shared_profile_claims   minutes long, of a request under way
--   catalog_evidence, wine_links   what the extra's own name was evidence for, or was verified to be: never inherited by a
--                             wine with another name (as a rename drops it, 0024)
--   wine_aliases              other names of the extra, which goes with its own name
--   wine_bottle_art           a picture published for the extra: its file is named after that wine
--   community_reviews         a review is about the wine it was published on, and gives way when its tasting moves (0052)
--   master_audit              the history of the extra itself (0030)
--   bottle_images.text_wine_id   a measurement of the label reader; emptied
-- NOT FILLED IN:            region, appellation, classification, country and bottle style of a target that has none. They
--                             describe one wine together, and half of one wine's beside half of another's can be wrong
--                             (a region in another country); the person can enter them on the wine that stays
-- Nothing to do:            private.catalog_search_entries follows the wines by itself; never about a household's own wine:
--                             shared_wine_profiles, catalog_labels, catalog_record_links,
--                             catalog_candidates, catalog_scan_reads, catalog_scan_signals, wine_sources.
-- Plain ids, not changed:   account_points.ref_id (a ledger, never rewritten, 0033), and answers kept to be repeated
--                             (private.bottle_add_requests, sommelier_messages).
-- Waiting for a lock is bounded: a busy database aborts the step cleanly, to be retried.
set local lock_timeout = '5s';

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
  -- 0096: first the years and then the grapes of the wines, each wine in the order of the ids, and only then the wines.
  -- Someone correcting a year, its alcohol or the grapes holds only that row, not the wine: they are waited for here, so
  -- that what they save is what the merge reads. Before the wines, as a bottle, tasting, value or price being added takes
  -- its year and then its wine (0074). The extra's rows go, so nobody may hold on to them (for update). The target's stay
  -- and are only kept from being edited (for no key update): rows that point at them are added meanwhile as always. Of a
  -- catalogue wine nothing is taken here, since the merge writes neither its alcohol nor its grapes.
  -- A write that takes the wine first and one of its years later (a bottle photo sent in, bottles of two years of the
  -- extra added in one go) can still meet a merge head-on. The database then undoes one of the two whole (40P01), and
  -- trying again works.
  -- Twice: what was added while the wines were waited for is seen the second time.
  for look in 1..2 loop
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
  update public.wishlist_items t
     set max_price_cents = s.max_price_cents
    from public.wishlist_items s
   where s.household_id = hid and s.wine_id = p_source and s.max_price_cents is not null
     and t.household_id = hid and t.wine_id = p_target and coalesce(t.year, 0) = coalesce(s.year, 0)
     and t.max_price_cents is null;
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
