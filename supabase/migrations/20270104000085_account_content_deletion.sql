-- Account deletion takes the person's own content out of households they share (App Store guideline 5.1.1(v)):
-- EXPAND. Additive only: the server live before this release never calls what is added here, and everything it does
-- keeps working unchanged (the new columns are filled by triggers, the guards only act while a deletion of this
-- release runs). Apply before the server of the same pull request is deployed (docs/MIGRATIONS.md, "Release 0085").
--
-- What a person's account deletion now removes, by their verified user id (never by membership, so households they
-- left or were removed from count too), through the service-role functions below only:
-- 1. Their label photos (bottle_images.created_by): bottles that wore one wear none (the drawn bottle instead), the
--    rows go, and in the SAME transaction every file of theirs that no remaining row names goes on a durable clean-up
--    list (private.storage_deletions); the server then removes the files and crosses them off. A crash at any point
--    leaves each file either named by a row or on the list, never forgotten. Bottles, wines and places stay.
-- 2. Their notes on bottles and wishes, also on other people's: a note has its own author now (bottles.notes_by,
--    wishlist_items.note_by), kept by the database whenever the text changes. A note is one person's only while
--    nobody else has written in it: whoever writes a note where there was none is its author, and keeps it while they
--    alone change it; once someone else (or a writer nobody knows) has words in it, it has no single author and it
--    stays, for everyone. Only the text goes; the bottle or wish stays, and so does when it last changed (also when
--    the sign-in itself is deleted at the end and on delete set null clears who added, opened or wrote it). Never
--    another person's words. Notes written before this release get an author only where it is certain: a household
--    that only ever had its creator in it, as far as the database can show (section 6); every other existing note
--    keeps no author and stays.
-- 3. The catalogue pictures made from their library photos (wine_bottle_art): the link from a source photo to the
--    picture made of it is kept from now on as its own record, history included (private.bottle_art_sources, also
--    when a photo is withdrawn or moved to another picture later); existing links are copied in. A picture made only
--    from their photos is deleted; one made from theirs and others' is deleted too (it is made from their photo), and
--    the other contributors' photos go back to the admin as approved, to be published again: nothing of theirs is
--    lost. A deleted picture's file goes on the existing list (bottle_art_orphans).
-- 4. A household they alone are in is CLAIMED first, atomically (private.household_closures): its invites are locked,
--    so a join under way finishes first and is seen, and from then on nobody can join it (join_household answers as
--    for an unknown code, so the attempt still counts against its rate limit). Only then are its photos
--    (rows and files, listed) and finally the household itself deleted, in bounded batches.
-- 5. While a deletion runs (a lease: 15 minutes after its last step), nothing new of that person's is taken: no label
--    photo, note, household, invite or library photo. The last check before the sign-in is deleted
--    (account_deletion_ready) waits for that person's writes under way and then counts what is left.
-- Every step is bounded (p_limit rows), can run again, and says what it did, so an account with thousands of photos
-- finishes over several requests. Every function is for the server's service role only; the new tables are private
-- (no client role, and no direct service-role access either). Waiting for a lock is bounded: a busy table aborts the
-- step cleanly, to be retried.
set local lock_timeout = '5s';

-- ---- 1. Who wrote a note; the lookups deletion needs ----------------------------------------------------------------
alter table public.bottles        add column if not exists notes_by uuid references auth.users on delete set null;
alter table public.wishlist_items add column if not exists note_by  uuid references auth.users on delete set null;
create index if not exists bottles_notes_by_idx         on public.bottles (notes_by) where notes_by is not null;
create index if not exists wishlist_items_note_by_idx   on public.wishlist_items (note_by) where note_by is not null;
create index if not exists bottle_images_created_by_idx on public.bottle_images (created_by) where created_by is not null;
-- whether a file is still named by a row, before it is removed
create index if not exists bottle_images_original_path_idx on public.bottle_images (original_path);
create index if not exists bottle_images_web_path_idx      on public.bottle_images (web_path) where web_path is not null;
create index if not exists bottle_images_texture_path_idx  on public.bottle_images (texture_path) where texture_path is not null;

-- ---- 2. Private tables ---------------------------------------------------------------------------------------------
-- A deletion under way: begun by its first step, kept running by every later one.
create table if not exists private.account_deletions (
  user_id    uuid        primary key references auth.users on delete cascade,
  started_at timestamptz not null default clock_timestamp(),
  seen_at    timestamptz not null default clock_timestamp()
);
-- A household the person deleting their account alone is in, claimed for deletion: nobody joins it any more.
create table if not exists private.household_closures (
  household_id uuid        primary key references public.households on delete cascade,
  user_id      uuid        not null references auth.users on delete cascade,
  claimed_at   timestamptz not null default clock_timestamp()
);
create index if not exists household_closures_user_idx on private.household_closures (user_id);
-- Files to remove from storage, listed in the transaction that removed the last row naming them. user_id: whose
-- account deletion listed it (its last check waits until they are gone).
create table if not exists private.storage_deletions (
  bucket    text        not null check (bucket in ('bottle-images')),
  path      text        not null,
  user_id   uuid        references auth.users on delete set null,
  queued_at timestamptz not null default clock_timestamp(),
  primary key (bucket, path)
);
create index if not exists storage_deletions_user_idx on private.storage_deletions (user_id, queued_at)
  where user_id is not null;
-- Which library photos a catalogue picture was made from: one row per picture and photo, kept when the photo later
-- moves to another picture or is withdrawn (the submission's own art_id only says the latest).
create table if not exists private.bottle_art_sources (
  art_id        uuid        not null references public.wine_bottle_art on delete cascade,
  submission_id uuid        not null,
  user_id       uuid        not null references auth.users on delete cascade,
  linked_at     timestamptz not null default clock_timestamp(),
  primary key (art_id, submission_id)
);
create index if not exists bottle_art_sources_user_idx on private.bottle_art_sources (user_id);

alter table private.account_deletions  enable row level security;
alter table private.household_closures enable row level security;
alter table private.storage_deletions  enable row level security;
alter table private.bottle_art_sources enable row level security;
revoke all on private.account_deletions, private.household_closures, private.storage_deletions,
  private.bottle_art_sources from public, anon, authenticated, service_role;

-- ---- 3. Helpers ----------------------------------------------------------------------------------------------------
create or replace function private.account_deletion_key(p_user uuid) returns bigint
  language sql immutable set search_path = '' as $$
  select pg_catalog.hashtextextended('cellr.account_deletion:' || p_user::text, 0)
$$;

-- Whether this person's account deletion is running: begun, and a step taken in the last 15 minutes.
create or replace function private.account_deleting(p_user uuid) returns boolean
  language sql volatile security definer set search_path = '' as $$
  select exists (select 1 from private.account_deletions d
                  where d.user_id = p_user and d.seen_at > clock_timestamp() - interval '15 minutes')
$$;

-- Refuses new content of a person whose account deletion is running. The lock is shared (one person's writes do not
-- wait for each other); the last check before the sign-in goes takes it exclusively, so it waits for every write of
-- theirs under way, and every later one finds the deletion running.
create or replace function private.refuse_while_deleting(p_user uuid) returns void
  language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_user is null then return; end if;
  perform pg_catalog.pg_advisory_xact_lock_shared(private.account_deletion_key(p_user));
  if private.account_deleting(p_user) then
    raise exception 'account_deleting' using errcode = 'P0001';
  end if;
end $$;

-- Who alone wrote the text a row holds now, or null: nobody, or more than one person, or someone unknown.
-- Blank text: nobody. A new row: the person adding it (a signed-in person, or the server acting for them, adds rows as
-- themselves), or, for a copy a database function makes of a row (it sets cellr.copied_note), the author it copies;
-- the service role on its own: only the author it names. A changed text: its writer, but only where there was no text
-- before or the text was theirs alone; changed in someone else's or an unknown writer's text, it has no single author
-- any more (and stays when anyone's account is deleted: never another person's words). The service role on its own
-- changing a text: only the author it names, else nobody known. An unchanged text keeps its author; the service role
-- may correct it, and an author set to null is taken from anyone (on delete set null, in whatever session it runs).
-- Clients cannot write the column (no grant): only this decides.
create or replace function private.note_author(p_insert boolean, p_text text, p_old_text text,
                                               p_old_by uuid, p_given_by uuid, p_added_by uuid)
  returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if nullif(btrim(coalesce(p_text, '')), '') is null then return null; end if;
  if p_insert then
    if me is null or coalesce(pg_catalog.current_setting('cellr.copied_note', true), '') = 'on' then
      return p_given_by;
    end if;
    return case when p_added_by = me then me end;
  end if;
  if p_text is not distinct from p_old_text then
    if p_given_by is null then return null; end if;
    return case when me is null then p_given_by else p_old_by end;
  end if;
  if me is null then
    return case when p_given_by is distinct from p_old_by then p_given_by end;
  end if;
  if nullif(btrim(coalesce(p_old_text, '')), '') is null or p_old_by = me then return me; end if;
  return null;
end $$;

-- Whether a row's text is the person's own new words: a non-blank text written now (not a copy). Their deletion
-- running, such a write is refused, also where the note would have no single author.
create or replace function private.new_words(p_text text, p_old_text text) returns boolean
  language sql immutable set search_path = '' as $$
  select nullif(pg_catalog.btrim(coalesce(p_text, '')), '') is not null and p_text is distinct from p_old_text
$$;

-- Keeps updated_at as it was where a row did not change as far as anyone using it can tell: updated_at is when a
-- gifted or removed bottle left, and a deletion is no event of that bottle. Two cases:
-- 1. A change the deletion's own functions make to someone else's row (a bottle that no longer wears a photo, a note
--    that went). Only a definer function of the database itself sets cellr.keep_updated_at, and it is honoured only
--    for a statement that does not run as a client role (a client cannot use it to hold its own change back).
-- 2. The only change is that references to people (the trigger's arguments: added_by, opened_by, the note's author)
--    went to null and nothing else changed: what on delete set null does when someone's sign-in is deleted, in
--    whatever session. Needs no switch; a change of anything else, or a person named instead of another, still moves
--    updated_at, so no real change is ever hidden by it.
-- Runs after <table>_updated (triggers of one kind fire in the order of their names).
create or replace function private.keep_updated_at() returns trigger
  language plpgsql set search_path = '' as $$
declare n jsonb; o jsonb; c text; cleared boolean := false;
begin
  if coalesce(pg_catalog.current_setting('cellr.keep_updated_at', true), '') = 'on'
     and current_user not in ('authenticated', 'anon', 'service_role') then
    new.updated_at := old.updated_at;
    return new;
  end if;
  if tg_nargs = 0 then return new; end if;
  n := pg_catalog.to_jsonb(new);
  o := pg_catalog.to_jsonb(old);
  foreach c in array tg_argv loop
    if n -> c = 'null'::jsonb and o -> c <> 'null'::jsonb then
      cleared := true;
    elsif n -> c is distinct from o -> c then
      return new;
    end if;
  end loop;
  if cleared and (n - tg_argv - 'updated_at') = (o - tg_argv - 'updated_at') then
    new.updated_at := old.updated_at;
  end if;
  return new;
end $$;
drop trigger if exists bottles_updated_kept on public.bottles;
create trigger bottles_updated_kept before update on public.bottles
  for each row execute function private.keep_updated_at('added_by', 'opened_by', 'notes_by');
drop trigger if exists wishlist_items_updated_kept on public.wishlist_items;
create trigger wishlist_items_updated_kept before update on public.wishlist_items
  for each row execute function private.keep_updated_at('added_by', 'note_by');

-- ---- 4. Triggers: the author of a note, and nothing new during a deletion ------------------------------------------
create or replace function private.bottles_note_author() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.notes_by := private.note_author(true, new.notes, null, null, new.notes_by, new.added_by);
    if coalesce(pg_catalog.current_setting('cellr.copied_note', true), '') <> 'on'
       and private.new_words(new.notes, null) then
      perform private.refuse_while_deleting(coalesce(auth.uid(), new.notes_by));
    end if;
  else
    new.notes_by := private.note_author(false, new.notes, old.notes, old.notes_by, new.notes_by, new.added_by);
    if private.new_words(new.notes, old.notes) then
      perform private.refuse_while_deleting(coalesce(auth.uid(), new.notes_by));
    elsif new.notes_by is not null and new.notes_by is distinct from old.notes_by then
      perform private.refuse_while_deleting(new.notes_by);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists bottles_note_author on public.bottles;
create trigger bottles_note_author before insert or update on public.bottles
  for each row execute function private.bottles_note_author();

create or replace function private.wishlist_note_author() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.note_by := private.note_author(true, new.note, null, null, new.note_by, new.added_by);
    if coalesce(pg_catalog.current_setting('cellr.copied_note', true), '') <> 'on'
       and private.new_words(new.note, null) then
      perform private.refuse_while_deleting(coalesce(auth.uid(), new.note_by));
    end if;
  else
    new.note_by := private.note_author(false, new.note, old.note, old.note_by, new.note_by, new.added_by);
    if private.new_words(new.note, old.note) then
      perform private.refuse_while_deleting(coalesce(auth.uid(), new.note_by));
    elsif new.note_by is not null and new.note_by is distinct from old.note_by then
      perform private.refuse_while_deleting(new.note_by);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists wishlist_items_note_author on public.wishlist_items;
create trigger wishlist_items_note_author before insert or update on public.wishlist_items
  for each row execute function private.wishlist_note_author();

create or replace function private.refuse_photo_while_deleting() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  perform private.refuse_while_deleting(new.created_by);
  return new;
end $$;
drop trigger if exists bottle_images_while_deleting on public.bottle_images;
create trigger bottle_images_while_deleting before insert on public.bottle_images
  for each row execute function private.refuse_photo_while_deleting();

create or replace function private.refuse_submission_while_deleting() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  perform private.refuse_while_deleting(new.user_id);
  return new;
end $$;
drop trigger if exists bottle_photo_submissions_while_deleting on public.bottle_photo_submissions;
create trigger bottle_photo_submissions_while_deleting before insert on public.bottle_photo_submissions
  for each row execute function private.refuse_submission_while_deleting();

create or replace function private.refuse_invite_while_deleting() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  perform private.refuse_while_deleting(new.created_by);
  return new;
end $$;
drop trigger if exists household_invites_while_deleting on public.household_invites;
create trigger household_invites_while_deleting before insert on public.household_invites
  for each row execute function private.refuse_invite_while_deleting();

-- Nobody joins (or creates) a household as a person whose deletion runs, and nobody joins a household claimed by a
-- deletion that runs.
create or replace function private.refuse_member_while_deleting() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  perform private.refuse_while_deleting(new.user_id);
  if exists (select 1 from private.household_closures c
              where c.household_id = new.household_id and c.user_id <> new.user_id
                and private.account_deleting(c.user_id)) then
    raise exception 'household_closing' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists household_members_while_deleting on public.household_members;
create trigger household_members_while_deleting before insert on public.household_members
  for each row execute function private.refuse_member_while_deleting();

-- Joining: as 20261010000002, with two changes. A household claimed by a running account deletion answers as an
-- unknown code does (null), without raising: raising would roll back the attempt's rate-limit event, and guesses would
-- not count (the reason it returns null at all). And a person whose own deletion runs is refused before anything is
-- counted. The trigger above stays as the backstop for any other way in. Same signature and grants.
create or replace function public.join_household(p_code text) returns uuid
  language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); inv public.household_invites; added int;
begin
  if uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  perform private.refuse_while_deleting(uid);
  if not private.consume_rate_limit(uid, 'join_household', 10, interval '1 hour') then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  select * into inv from public.household_invites
   where code_hash = encode(sha256(convert_to(lower(regexp_replace(coalesce(p_code, ''), '[^0-9a-fA-F]', '', 'g')), 'utf8')), 'hex')
     and expires_at > now() and uses < max_uses
   for update;
  if not found then return null; end if;
  if exists (select 1 from private.household_closures c
              where c.household_id = inv.household_id and c.user_id <> uid
                and private.account_deleting(c.user_id)) then
    return null;
  end if;

  insert into public.household_members (household_id, user_id, role)
  values (inv.household_id, uid, 'member') on conflict do nothing;
  get diagnostics added = row_count;
  if added > 0 then update public.household_invites set uses = uses + 1 where id = inv.id; end if;
  update public.profiles set active_household_id = coalesce(active_household_id, inv.household_id) where id = uid;
  return inv.household_id;
end $$;

-- The source of a picture, recorded whenever a library photo is used for one.
create or replace function private.record_bottle_art_source() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if new.art_id is not null then
    insert into private.bottle_art_sources (art_id, submission_id, user_id)
    values (new.art_id, new.id, new.user_id)
    on conflict (art_id, submission_id) do nothing;
  end if;
  return null;
end $$;
drop trigger if exists bottle_photo_submissions_art_source on public.bottle_photo_submissions;
create trigger bottle_photo_submissions_art_source after insert or update of art_id on public.bottle_photo_submissions
  for each row execute function private.record_bottle_art_source();

-- ---- 5. Merging two wines copies a wish's note with its author ------------------------------------------------------
-- As 20261226000076, except: the wishes copied onto the target keep who wrote their note (note_by), marked as a copy
-- for the trigger above. Same signature and grants (create or replace keeps them).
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

  -- Wishes and favourites follow the wine. A wish copied keeps who wrote its note (0085).
  perform pg_catalog.set_config('cellr.copied_note', 'on', true);
  insert into public.wishlist_items (household_id, wine_id, year, note, max_price_cents, added_by, note_by)
    select household_id, p_target, year, note, max_price_cents, added_by, note_by
      from public.wishlist_items where household_id = hid and wine_id = p_source
    on conflict do nothing;
  perform pg_catalog.set_config('cellr.copied_note', '', true);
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

-- ---- 6. Existing notes: an author only where it is certain --------------------------------------------------------
-- A household that only ever had one person in it, as far as the database can show: its creator is its only member,
-- no invite of it was ever used or made by anyone else, and nobody else's id is on anything in it (bottles added or
-- opened, an opened bottle without a name, photos, wishes, tastings; a row whose person was deleted shows no name and
-- counts as someone else). Its notes are its creator's. The one thing the database cannot see is an invite that was
-- used and then deleted by hand outside CELLR's apps (they never delete one): such a household is not told apart.
-- Every other existing note keeps no author, and stays when anyone's account is deleted. only_member_ever answers
-- that household's creator, or null.
create or replace function private.only_member_ever(p_household uuid) returns uuid
  language sql stable security definer set search_path = '' as $$
  select h.created_by
    from public.households h
   where h.id = p_household and h.created_by is not null
     and exists (select 1 from public.household_members m where m.household_id = h.id and m.user_id = h.created_by)
     and not exists (select 1 from public.household_members m
                      where m.household_id = h.id and m.user_id <> h.created_by)
     and not exists (select 1 from public.household_invites i
                      where i.household_id = h.id and (i.uses > 0 or i.created_by <> h.created_by))
     and not exists (select 1 from public.bottles b
                      where b.household_id = h.id
                        and (b.added_by is distinct from h.created_by
                             or (b.opened_by is not null and b.opened_by <> h.created_by)
                             or (b.status <> 'in_cellar' and b.opened_by is null and b.opened_at is not null)))
     and not exists (select 1 from public.bottle_images i
                      where i.household_id = h.id and i.created_by is distinct from h.created_by)
     and not exists (select 1 from public.wishlist_items w
                      where w.household_id = h.id and w.added_by is distinct from h.created_by)
     and not exists (select 1 from public.tastings t where t.household_id = h.id and t.user_id <> h.created_by)
$$;
revoke all on function private.only_member_ever(uuid) from public, anon, authenticated, service_role;

-- One statement (also where the file is applied statement by statement), with updated_at kept as it was: it is when
-- a gifted or removed bottle left, and naming a note's author is no change of the bottle (keep_updated_at above).
do $$
begin
  perform pg_catalog.set_config('cellr.keep_updated_at', 'on', true);
  -- materialized: only_member_ever runs once per household
  with certain as materialized
    (select h.id as household_id, private.only_member_ever(h.id) as user_id from public.households h)
  update public.bottles b set notes_by = c.user_id
    from certain c
   where c.user_id is not null and b.household_id = c.household_id and b.notes_by is null
     and nullif(btrim(coalesce(b.notes, '')), '') is not null;
  with certain as materialized
    (select h.id as household_id, private.only_member_ever(h.id) as user_id from public.households h)
  update public.wishlist_items w set note_by = c.user_id
    from certain c
   where c.user_id is not null and w.household_id = c.household_id and w.note_by is null
     and nullif(btrim(coalesce(w.note, '')), '') is not null;
  perform pg_catalog.set_config('cellr.keep_updated_at', '', true);
end $$;

-- Pictures already made from library photos: the link the submissions hold today.
insert into private.bottle_art_sources (art_id, submission_id, user_id)
  select s.art_id, s.id, s.user_id from public.bottle_photo_submissions s where s.art_id is not null
on conflict (art_id, submission_id) do nothing;

-- ---- 7. Deleting a person's content (service role only) -------------------------------------------------------------
-- Takes these label photos away: no bottle wears them any more, the rows go, and each of their files that no remaining
-- row names goes on the clean-up list, in this same transaction. Returns how many rows went.
create or replace function private.drop_label_photos(p_ids uuid[], p_user uuid) returns int
  language plpgsql volatile security definer set search_path = '' as $$
declare
  homes uuid[];
  paths text[];
  n int;
begin
  if coalesce(cardinality(p_ids), 0) = 0 then return 0; end if;
  select coalesce(array_agg(distinct i.household_id), '{}'),
         coalesce(array_agg(distinct f.path) filter (where f.path is not null), '{}')
    into homes, paths
    from public.bottle_images i
    cross join lateral unnest(array[i.original_path, i.web_path, i.texture_path]) as f(path)
   where i.id = any (p_ids);
  -- the drawn bottle instead (a bottle can only wear a photo of its own household); when it last changed stays
  -- the bottles first, in the order of their ids, as the note step locks them: two deletions at once never deadlock
  perform 1 from public.bottles b
   where b.household_id = any (homes) and (b.front_image_id = any (p_ids) or b.back_image_id = any (p_ids))
   order by b.id for update;
  perform pg_catalog.set_config('cellr.keep_updated_at', 'on', true);
  update public.bottles b set front_image_id = null
   where b.household_id = any (homes) and b.front_image_id = any (p_ids);
  update public.bottles b set back_image_id = null
   where b.household_id = any (homes) and b.back_image_id = any (p_ids);
  perform pg_catalog.set_config('cellr.keep_updated_at', '', true);
  delete from public.bottle_images i where i.id = any (p_ids);
  get diagnostics n = row_count;
  -- a statement of its own: it sees the rows deleted above as gone
  insert into private.storage_deletions (bucket, path, user_id)
    select 'bottle-images', f.path, p_user
      from unnest(paths) as f(path)
     where not exists (select 1 from public.bottle_images k
                        where k.original_path = f.path or k.web_path = f.path or k.texture_path = f.path)
  on conflict (bucket, path) do nothing;
  return n;
end $$;

-- One bounded step of deleting a person's content, in this order: claim the households they alone are in; delete a
-- claimed household (its photos in batches, then the household); their label photos anywhere else; the notes they
-- wrote on bottles; on wishes; the pictures made from their library photos. Each call does one batch of at most
-- p_limit rows (or one claim round), keeps the deletion running, and answers what it did; { "done": true } when
-- nothing is left to do. Safe to call again at any time, also in parallel (the rows it works on are locked).
create or replace function public.account_deletion_step(p_user uuid, p_limit int default 200) returns jsonb
  language plpgsql volatile security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  lim int := least(greatest(coalesce(p_limit, 200), 1), 1000);
  h uuid;
  ids uuid[];
  arts uuid[];
  n int;
  claimed int := 0;
begin
  if p_user is null or not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  insert into private.account_deletions (user_id) values (p_user)
  on conflict (user_id) do update set seen_at = clock_timestamp();

  -- 1. Claim each household only this person is in. Its invites are locked first: a join under way holds its
  --    invite until it is done, so it is seen here; every later join finds the claim and is refused. A claim left
  --    by someone else (a deletion given up, by a person no longer its only member) is taken over.
  for h in
    select m.household_id from public.household_members m
     where m.user_id = p_user
       and not exists (select 1 from private.household_closures c
                        where c.household_id = m.household_id and c.user_id = p_user)
       and not exists (select 1 from public.household_members o
                        where o.household_id = m.household_id and o.user_id <> p_user)
     order by m.household_id
  loop
    -- invites before the household row, as a join takes them (no deadlock); no key update leaves a join's own
    -- foreign-key check free, so it ends (and is seen) instead of waiting for this step
    perform 1 from public.household_invites i where i.household_id = h for update;
    perform 1 from public.households x where x.id = h for no key update;
    if exists (select 1 from public.household_members m where m.household_id = h and m.user_id = p_user)
       and not exists (select 1 from public.household_members o where o.household_id = h and o.user_id <> p_user) then
      insert into private.household_closures (household_id, user_id) values (h, p_user)
      on conflict (household_id) do update set user_id = excluded.user_id, claimed_at = clock_timestamp();
      claimed := claimed + 1;
    end if;
  end loop;
  if claimed > 0 then
    return jsonb_build_object('done', false, 'claimed', claimed);
  end if;

  -- 2. A claimed household goes: its photos first, in batches (files listed), then the household with everything
  --    else in it. Only while it is still theirs alone: one someone joined after all is no longer claimed.
  for h in select c.household_id from private.household_closures c where c.user_id = p_user order by 1 loop
    perform 1 from public.household_invites i where i.household_id = h for update;
    perform 1 from public.households x where x.id = h for no key update;
    if not exists (select 1 from public.household_members m where m.household_id = h and m.user_id = p_user)
       or exists (select 1 from public.household_members o where o.household_id = h and o.user_id <> p_user) then
      delete from private.household_closures c where c.household_id = h;
      continue;
    end if;
    select coalesce(array_agg(s.id), '{}') into ids
      from (select i.id from public.bottle_images i where i.household_id = h order by i.id limit lim for update) s;
    if cardinality(ids) > 0 then
      return jsonb_build_object('done', false, 'household', h, 'photos', private.drop_label_photos(ids, p_user));
    end if;
    delete from public.households x where x.id = h;   -- bottles, places, wines, wishes and their pictures with it
    return jsonb_build_object('done', false, 'household', h, 'deleted', true);
  end loop;

  -- 3. Their label photos anywhere else: households they share, and ones they left or were removed from.
  select coalesce(array_agg(s.id), '{}') into ids
    from (select i.id from public.bottle_images i where i.created_by = p_user order by i.id limit lim for update) s;
  if cardinality(ids) > 0 then
    return jsonb_build_object('done', false, 'photos', private.drop_label_photos(ids, p_user));
  end if;

  -- 4. The notes they alone wrote, on anyone's bottles and wishes: the text only, and when the row last changed stays.
  perform pg_catalog.set_config('cellr.keep_updated_at', 'on', true);
  update public.bottles b set notes = null
   where b.id in (select x.id from public.bottles x where x.notes_by = p_user order by x.id limit lim for update);
  get diagnostics n = row_count;
  if n = 0 then
    update public.wishlist_items w set note = null
     where w.id in (select x.id from public.wishlist_items x where x.note_by = p_user order by x.id limit lim for update);
    get diagnostics n = row_count;
    perform pg_catalog.set_config('cellr.keep_updated_at', '', true);
    if n > 0 then return jsonb_build_object('done', false, 'wishes', n); end if;
  else
    perform pg_catalog.set_config('cellr.keep_updated_at', '', true);
    return jsonb_build_object('done', false, 'notes', n);
  end if;

  -- 5. The pictures made from their library photos. The other contributors' photos of such a picture go back to the
  --    admin as approved (while their photos are kept), to be published again; the picture goes, and its file onto
  --    the pictures' own clean-up list (bottle_art_orphans, by the trigger of 20261105000028).
  select coalesce(array_agg(s.art_id), '{}') into arts
    from (select distinct a.art_id from private.bottle_art_sources a where a.user_id = p_user
           order by a.art_id limit lim) s;
  if cardinality(arts) > 0 then
    perform 1 from public.wine_bottle_art a where a.id = any (arts) order by a.id for update;
    update public.bottle_photo_submissions s set status = 'approved'
     where s.art_id = any (arts) and s.user_id <> p_user and s.status = 'used' and s.photos_purged_at is null;
    delete from public.wine_bottle_art a where a.id = any (arts);
    get diagnostics n = row_count;
    -- a picture already gone took its sources with it; any left over are crossed off here
    delete from private.bottle_art_sources a where a.user_id = p_user and a.art_id = any (arts);
    return jsonb_build_object('done', false, 'pictures', n);
  end if;

  return jsonb_build_object('done', true);
end $$;

-- The next files to remove from storage for this person's deletion, at most p_limit (bucket bottle-images). A file a
-- row names again is not removed: its entry is crossed off and it stays.
create or replace function public.account_files_take(p_user uuid, p_limit int default 100) returns text[]
  language plpgsql volatile security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  lim int := least(greatest(coalesce(p_limit, 100), 1), 1000);
  got text[];
  n int;
begin
  if p_user is null then raise exception 'invalid_arguments' using errcode = '22023'; end if;
  loop
    select array_agg(s.path order by s.path) into got
      from (select q.path from private.storage_deletions q
             where q.user_id = p_user and q.bucket = 'bottle-images'
             order by q.queued_at, q.path limit lim) s;
    if got is null then return '{}'; end if;
    delete from private.storage_deletions q
     where q.bucket = 'bottle-images' and q.path = any (got)
       and exists (select 1 from public.bottle_images k
                    where k.original_path = q.path or k.web_path = q.path or k.texture_path = q.path);
    get diagnostics n = row_count;
    if n = 0 then return got; end if;   -- else some were kept: take the batch again without them
  end loop;
end $$;

-- Crosses off files the server removed from storage. Returns how many.
create or replace function public.account_files_done(p_user uuid, p_paths text[]) returns int
  language plpgsql volatile security definer set search_path = '' set lock_timeout = '5s' as $$
declare n int;
begin
  if p_user is null then raise exception 'invalid_arguments' using errcode = '22023'; end if;
  delete from private.storage_deletions q
   where q.user_id = p_user and q.bucket = 'bottle-images' and q.path = any (coalesce(p_paths, '{}'));
  get diagnostics n = row_count;
  return n;
end $$;

-- The last check before the sign-in is deleted. It first waits for every write of this person's under way (they hold
-- the shared lock); every later one finds the deletion running and is refused. Then it counts what is left that is
-- theirs: households they alone are in, label photos, notes, wishes' notes, pictures from their library photos, files
-- still to remove. ready only when all of that is none and no household would be left without an owner (stuck: the
-- households where they are the only owner and others remain). { "ready": false, "started": false } when no step ran.
create or replace function public.account_deletion_ready(p_user uuid) returns jsonb
  language plpgsql volatile security definer set search_path = '' set lock_timeout = '5s' as $$
declare
  remaining jsonb;
  stuck uuid[];
begin
  if p_user is null then raise exception 'invalid_arguments' using errcode = '22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(private.account_deletion_key(p_user));
  update private.account_deletions d set seen_at = clock_timestamp() where d.user_id = p_user;
  if not found then return jsonb_build_object('ready', false, 'started', false); end if;
  select coalesce(array_agg(m.household_id order by m.household_id), '{}') into stuck
    from public.household_members m
   where m.user_id = p_user and m.role = 'owner'
     and exists (select 1 from public.household_members o where o.household_id = m.household_id and o.user_id <> p_user)
     and not exists (select 1 from public.household_members o
                      where o.household_id = m.household_id and o.user_id <> p_user and o.role = 'owner');
  remaining := jsonb_build_object(
    'households', (select count(*) from public.household_members m
                    where m.user_id = p_user
                      and not exists (select 1 from public.household_members o
                                       where o.household_id = m.household_id and o.user_id <> p_user)),
    'photos', (select count(*) from public.bottle_images i where i.created_by = p_user),
    'notes', (select count(*) from public.bottles b where b.notes_by = p_user),
    'wishes', (select count(*) from public.wishlist_items w where w.note_by = p_user),
    'pictures', (select count(*) from private.bottle_art_sources a where a.user_id = p_user),
    'files', (select count(*) from private.storage_deletions q where q.user_id = p_user));
  return jsonb_build_object(
    'ready', cardinality(stuck) = 0
             and not exists (select 1 from jsonb_each(remaining) e where (e.value)::text::bigint <> 0),
    'started', true,
    'left', remaining,
    'stuck', to_jsonb(stuck));
end $$;

-- ---- 8. Privileges --------------------------------------------------------------------------------------------------
revoke all on function private.account_deletion_key(uuid), private.account_deleting(uuid),
  private.refuse_while_deleting(uuid), private.note_author(boolean, text, text, uuid, uuid, uuid),
  private.new_words(text, text), private.keep_updated_at(),
  private.bottles_note_author(), private.wishlist_note_author(), private.refuse_photo_while_deleting(),
  private.refuse_submission_while_deleting(), private.refuse_invite_while_deleting(),
  private.refuse_member_while_deleting(), private.record_bottle_art_source(),
  private.drop_label_photos(uuid[], uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.account_deletion_step(uuid, int), public.account_files_take(uuid, int),
  public.account_files_done(uuid, text[]), public.account_deletion_ready(uuid)
  from public, anon, authenticated;
grant execute on function public.account_deletion_step(uuid, int), public.account_files_take(uuid, int),
  public.account_files_done(uuid, text[]), public.account_deletion_ready(uuid)
  to service_role;
