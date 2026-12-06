-- Bottle photography, hardened (Scanner 2.0, sprint A.1). On top of the bottle library (20261105000028), its 1–3 photo
-- contributions (20261107000030) and the contribution status (20261110000033). Additive: no row is removed, no
-- existing column changes, every earlier contribution stays as it is. The whole lifecycle, and what is and is not
-- verified: docs/sprints/scanner-2/PHOTOGRAPHY-LIFECYCLE.md.
--
-- 1. Roles are stored, not inferred: bottle_photo_images.role (front | back | extra). Null for every photo sent
--    before this step and for a client that sends no roles; those are shown by position, as before.
-- 2. The content of a photo is known: bottle_photo_images.content_sha256, the SHA-256 of the cleaned bytes the server
--    stored. The same bytes twice in one contribution are refused; the same bytes from the same person for the same
--    wine after a rejection are refused (they would be rejected again); the same bytes from another person or for
--    another wine are accepted and counted for the admin. A hash of a private photo is private: it lives in the same
--    table, which no signed-in person can read, and no function returns it.
-- 3. A person can withdraw a contribution that is still pending or approved (withdraw_bottle_photos): its rows go,
--    the points it earned go with it, and the server then removes the files. A contribution whose picture was
--    published ('used') cannot be withdrawn here; the published picture (wine_bottle_art) is another object.
-- 4. Retention of raw photos is PROPOSED, not active: private.bottle_photo_settings holds two periods, both NULL
--    (= keep, today's behaviour). Nothing in this migration sets them, no job is scheduled, and the service role
--    cannot write the table. Setting a period takes a later migration (an owner decision); even then nothing is
--    removed until the maintenance script is run by hand with --apply.
--
-- submit_bottle_photos keeps its signature (uuid, jsonb, boolean) and every guarantee of 20261110000033: the role
-- and the hash are two optional keys of each element of p_photos, so a client that sends neither is served exactly
-- as before, and the new app works against a database without this step (the old function ignores the extra keys).

-- ---- 1. Columns ----------------------------------------------------------------------------------------------------
alter table public.bottle_photo_images
  add column role text check (role in ('front', 'back', 'extra')),
  add column content_sha256 text check (content_sha256 ~ '^[0-9a-f]{64}$');
-- at most one of each role in a contribution (old rows have no role and are not concerned)
create unique index bottle_photo_images_role_once on public.bottle_photo_images (submission_id, role)
  where role is not null;
-- "who else sent these bytes" is read by hash
create index bottle_photo_images_sha_idx on public.bottle_photo_images (content_sha256)
  where content_sha256 is not null;
comment on column public.bottle_photo_images.role is
  'front | back | extra, as the sender placed it. NULL: sent before 20261211000061 or without roles; read position instead.';
comment on column public.bottle_photo_images.content_sha256 is
  'SHA-256 (hex) of the cleaned bytes as stored. Private data: never granted to or returned for a signed-in person.';

-- set when the raw photos of a contribution were removed by the retention purge (section 6); the record itself stays
alter table public.bottle_photo_submissions add column photos_purged_at timestamptz;

-- Which contribution a ledger row was paid for, so withdrawing that contribution can take exactly that row back.
alter table public.account_points
  add column submission_id uuid references public.bottle_photo_submissions on delete set null;
create index account_points_submission_idx on public.account_points (submission_id)
  where submission_id is not null;
-- Earlier rewards: the ledger row and the contribution's reward were written by the same statement of time (now() in
-- one transaction), for the same person and wine. Only a pair that is unambiguous both ways is linked; anything else
-- stays unlinked, and such a contribution cannot be withdrawn in the app (it is refused, never guessed).
with pairs as (
  select a.id as aid, s.id as sid,
         count(*) over (partition by a.id) as per_ledger, count(*) over (partition by s.id) as per_submission
    from public.account_points a
    join public.bottle_photo_submissions s
      on s.user_id = a.user_id and s.reward_points is not null and s.reward_granted_at = a.created_at
     and (s.source_wine_id is null or s.source_wine_id = a.ref_id)
   where a.reason = 'bottle_photo' and a.submission_id is null
)
update public.account_points a set submission_id = p.sid
  from pairs p where p.aid = a.id and p.per_ledger = 1 and p.per_submission = 1;

-- ---- 2. Sending: roles and content, on top of every earlier rule ---------------------------------------------------
-- Same as 20261110000033 (consent, 1 to 3 photos, each path under the sender's own folder and really stored, a bottle
-- of that vintage in one of the sender's households, the identity lock, one active contribution per person and wine,
-- 20 a day, the reward once per person and identity), plus, only where the caller gives them:
--   role    all photos or none; each of front | back | extra at most once; exactly one front ('bad_roles')
--   sha256  64 hex characters ('bad_photos'); the same twice in one contribution is 'duplicate_photo'; the same as a
--           photo of the sender's own rejected contribution for this wine identity is 'photo_rejected_before'
create or replace function public.submit_bottle_photos(p_vintage_id uuid, p_photos jsonb, p_consent boolean)
  returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  v record;
  hid uuid;
  canon uuid;
  k uuid;
  sid uuid;
  ph jsonb;
  n int;
  i int := 0;
  earned int := 0;
  reward constant int := 10;
  with_role int;
begin
  if me is null then raise exception 'not_found'; end if;
  if p_consent is not true then raise exception 'consent_required' using errcode = '22023'; end if;
  if p_photos is null or jsonb_typeof(p_photos) <> 'array' then raise exception 'bad_photos' using errcode = '22023'; end if;
  n := jsonb_array_length(p_photos);
  if n < 1 or n > 3 then raise exception 'bad_photos' using errcode = '22023'; end if;
  for ph in select * from jsonb_array_elements(p_photos) loop
    if coalesce(ph->>'path', '') not like me::text || '/%'
       or not exists (select 1 from storage.objects o where o.bucket_id = 'bottle-submissions' and o.name = ph->>'path')
       or (select count(*) from jsonb_array_elements(p_photos) x where x->>'path' = ph->>'path') > 1 then
      raise exception 'bad_path' using errcode = '22023';
    end if;
  end loop;

  -- roles: given for every photo or for none; a contribution with roles has exactly one front and no role twice
  select count(*) into with_role from jsonb_array_elements(p_photos) x where x->>'role' is not null;
  if with_role > 0 then
    if with_role <> n
       or exists (select 1 from jsonb_array_elements(p_photos) x where x->>'role' not in ('front', 'back', 'extra'))
       or (select count(distinct x->>'role') from jsonb_array_elements(p_photos) x) <> n
       or (select count(*) from jsonb_array_elements(p_photos) x where x->>'role' = 'front') <> 1 then
      raise exception 'bad_roles' using errcode = '22023';
    end if;
  end if;
  -- content: a hash is well-formed, and never twice in one contribution
  if exists (select 1 from jsonb_array_elements(p_photos) x
              where x->>'sha256' is not null and x->>'sha256' !~ '^[0-9a-f]{64}$') then
    raise exception 'bad_photos' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_photos) x where x->>'sha256' is not null
              group by x->>'sha256' having count(*) > 1) then
    raise exception 'duplicate_photo';
  end if;

  select b.household_id into hid from public.bottles b
   where b.vintage_id = p_vintage_id and b.household_id = any (private.my_household_ids())
     and b.status in ('in_cellar', 'opened')
   order by (b.status = 'in_cellar') desc, b.created_at desc limit 1;
  if hid is null then raise exception 'not_found'; end if;
  select wv.id as vintage_id, wv.year, w.id as wine_id, w.name, w.wine_type, w.status, p.name as producer
    into v
    from public.wine_vintages wv join public.wines w on w.id = wv.wine_id join public.producers p on p.id = w.producer_id
   where wv.id = p_vintage_id;
  if not found then raise exception 'not_found'; end if;

  -- one active contribution per person and wine (any vintage): two requests at once wait for each other here
  k := private.bottle_photo_key(v.wine_id);
  perform pg_advisory_xact_lock(hashtextextended('bottle_photo:' || me::text || ':' || k::text, 0));
  if exists (select 1 from private.my_bottle_photo_keys(me) m
              where (m.key = k or m.canonical_wine_id = k) and m.status in ('pending', 'approved', 'used')) then
    raise exception 'already_contributed';
  end if;

  -- the very bytes of the sender's own rejected contribution for this wine: they would be rejected again
  if exists (
    select 1 from public.bottle_photo_images im
      join public.bottle_photo_submissions s on s.id = im.submission_id
     where s.user_id = me and s.status = 'rejected'
       and im.content_sha256 in (select x->>'sha256' from jsonb_array_elements(p_photos) x
                                  where x->>'sha256' is not null)
       and (coalesce(private.bottle_photo_key(s.source_wine_id), s.canonical_wine_id) = k
            or s.canonical_wine_id = k)) then
    raise exception 'photo_rejected_before';
  end if;

  if (select count(*) from public.bottle_photo_submissions s
       where s.user_id = me and s.created_at > now() - interval '24 hours') >= 20 then
    raise exception 'rate_limited' using errcode = '54000';
  end if;
  canon := case when v.status = 'canonical' then v.wine_id end;

  insert into public.bottle_photo_submissions
    (user_id, household_id, source_wine_id, source_vintage_id, canonical_wine_id, producer_text, wine_text, wine_type,
     year, photo_path, width, height, consent_granted_at)
  values (me, hid, v.wine_id, v.vintage_id, canon, left(v.producer, 120), left(v.name, 160), v.wine_type, v.year,
          p_photos->0->>'path', (p_photos->0->>'width')::int, (p_photos->0->>'height')::int, now())
  returning id into sid;
  for ph in select * from jsonb_array_elements(p_photos) loop
    i := i + 1;
    insert into public.bottle_photo_images (submission_id, position, photo_path, width, height, role, content_sha256)
    values (sid, i, ph->>'path', (ph->>'width')::int, (ph->>'height')::int, ph->>'role', ph->>'sha256');
  end loop;

  -- The reward: once per person and wine identity. A reward already in the ledger for any wine of this identity (a
  -- household wine rewarded before it was verifiably linked to this catalogue wine, or the other way round) counts.
  -- Checked under the identity lock above, so two requests at once (via either wine) cannot both be paid.
  if private.bottle_photo_reward(me, k) = 0 then
    insert into public.account_points (user_id, reason, ref_id, points, submission_id)
    values (me, 'bottle_photo', coalesce(canon, v.wine_id), reward, sid)
    on conflict on constraint account_points_once do nothing;
    if found then
      earned := reward;
      update public.bottle_photo_submissions set reward_points = reward, reward_granted_at = now() where id = sid;
    end if;
  end if;
  return jsonb_build_object('id', sid, 'points', earned);
end $$;
revoke all on function public.submit_bottle_photos(uuid, jsonb, boolean) from public, anon;
grant execute on function public.submit_bottle_photos(uuid, jsonb, boolean) to authenticated;

-- ---- 3. My active contribution per wine ----------------------------------------------------------------------------
-- For the signed-in person, per wine they can see: their own contribution that is pending, approved or used (the
-- newest, if history left more than one): its id, what THAT contribution earned (not what the ledger holds for the
-- wine), when it was sent, and whether it can still be withdrawn. Nobody else's contribution is ever revealed.
create function public.bottle_photo_active(p_wine_ids uuid[])
  returns table (wine_id uuid, submission_id uuid, points int, sent_at timestamptz, withdrawable boolean)
  language sql stable security definer set search_path = '' as $$
  with w as (
    select x.id, private.bottle_photo_key(x.id) as k from public.wines x
     where x.id = any (p_wine_ids[1:100])
       and (x.status = 'canonical' or x.owner_household_id = any (private.my_household_ids()))
  )
  select w.id, a.id, coalesce(a.reward_points, 0), a.created_at, a.status in ('pending', 'approved')
    from w
    cross join lateral (
      select s.id, s.reward_points, s.created_at, s.status
        from public.bottle_photo_submissions s
       where s.user_id = auth.uid() and s.status in ('pending', 'approved', 'used')
         and (coalesce(private.bottle_photo_key(s.source_wine_id), s.canonical_wine_id) = w.k
              or s.canonical_wine_id = w.k)
       order by s.created_at desc, s.id
       limit 1) a
$$;
revoke all on function public.bottle_photo_active(uuid[]) from public, anon;
grant execute on function public.bottle_photo_active(uuid[]) to authenticated;

-- ---- 4. Withdrawing a contribution ---------------------------------------------------------------------------------
-- As the sender, and only their own: a contribution that is pending or approved is removed with its photo rows, and
-- the points it earned are taken out of the ledger (the row paid for exactly this contribution). Returns the file
-- paths for the server to remove, and the points taken back. Refused, with nothing changed:
--   not_found              not theirs, or not there
--   not_withdrawable       rejected (nothing is waiting), or used: a picture was published from it
--   points_not_reversible  it earned points but the ledger row paid for it cannot be told for certain (a reward from
--                          before this step that the backfill above could not link): never guessed
-- The published picture of a wine is not touched here: it is another object with its own life.
create function public.withdraw_bottle_photos(p_submission_id uuid)
  returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  s record;
  k uuid;
  back int := 0;
  paths text[];
begin
  if me is null then raise exception 'not_found'; end if;
  select x.id, x.source_wine_id, x.canonical_wine_id into s
    from public.bottle_photo_submissions x where x.id = p_submission_id and x.user_id = me;
  if not found then raise exception 'not_found'; end if;
  -- the same lock sending takes, so a send and a withdrawal of one person for one wine never interleave
  k := coalesce(private.bottle_photo_key(s.source_wine_id), s.canonical_wine_id);
  if k is not null then
    perform pg_advisory_xact_lock(hashtextextended('bottle_photo:' || me::text || ':' || k::text, 0));
  end if;
  -- and the row itself, against a review or a publication at the same moment (both lock it too)
  select x.id, x.status, x.reward_points, x.photo_path into s
    from public.bottle_photo_submissions x where x.id = p_submission_id and x.user_id = me for update;
  if not found then raise exception 'not_found'; end if;
  if s.status not in ('pending', 'approved') then raise exception 'not_withdrawable'; end if;

  if s.reward_points is not null then
    delete from public.account_points a
     where a.submission_id = s.id and a.user_id = me and a.reason = 'bottle_photo'
    returning a.points into back;
    if not found then raise exception 'points_not_reversible'; end if;
  end if;

  select coalesce(array_agg(distinct x.p), '{}') into paths from (
    select s.photo_path as p
    union
    select im.photo_path from public.bottle_photo_images im where im.submission_id = s.id) x;
  delete from public.bottle_photo_submissions where id = s.id;   -- its photo rows go with it
  return jsonb_build_object('id', s.id, 'points', coalesce(back, 0), 'paths', to_jsonb(paths));
end $$;
revoke all on function public.withdraw_bottle_photos(uuid) from public, anon;
grant execute on function public.withdraw_bottle_photos(uuid) to authenticated;

-- ---- 5. The admin's view: roles, and photos that were sent before ----------------------------------------------------
-- As 20261107000030, plus per photo its role (null: by position) and how many photos of OTHER contributions have the
-- same bytes, with the earliest of those contributions to look at; and photosPurgedAt (then there are no photos to
-- show). The hash itself is not returned.
create or replace function public.admin_bottle_photo(p_id uuid)
  returns jsonb language sql stable security definer set search_path = '' as $$
  select case when s.id is null then null else private.bottle_photo_json(s) || jsonb_build_object(
    'photoPath', s.photo_path,
    'photosPurgedAt', s.photos_purged_at,
    'photos', case when s.photos_purged_at is not null then '[]'::jsonb else
      coalesce((select jsonb_agg(jsonb_build_object(
                         'position', i.position, 'width', i.width, 'height', i.height, 'role', i.role,
                         'duplicates', (select count(*) from public.bottle_photo_images o
                                         where o.content_sha256 = i.content_sha256 and o.submission_id <> s.id),
                         'duplicateOf', (select o.submission_id from public.bottle_photo_images o
                                          where o.content_sha256 = i.content_sha256 and o.submission_id <> s.id
                                          order by o.created_at, o.id limit 1)) order by i.position)
                  from public.bottle_photo_images i where i.submission_id = s.id),
               jsonb_build_array(jsonb_build_object('position', 1, 'width', s.width, 'height', s.height))) end,
    'related', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'status', o.status, 'createdAt', o.created_at)
                                          order by o.created_at desc)
                           from public.bottle_photo_submissions o
                          where o.id <> s.id and ((s.source_wine_id is not null and o.source_wine_id = s.source_wine_id)
                                or (s.canonical_wine_id is not null and o.canonical_wine_id = s.canonical_wine_id))),
                        '[]'::jsonb)) end
    from (select * from public.bottle_photo_submissions where id = p_id) s
$$;
revoke all on function public.admin_bottle_photo(uuid) from public, anon, authenticated;
grant execute on function public.admin_bottle_photo(uuid) to service_role;

-- A person's photo files that a row still stands for (account deletion, and the sweep of files no row names). As
-- 20261107000030, except that a contribution whose raw photos were purged no longer names its first file.
create or replace function public.bottle_photo_paths_of(p_user uuid)
  returns text[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct x.p), '{}') from (
    select s.photo_path as p from public.bottle_photo_submissions s
     where s.user_id = p_user and s.photos_purged_at is null
    union
    select i.photo_path from public.bottle_photo_images i
      join public.bottle_photo_submissions s on s.id = i.submission_id where s.user_id = p_user) x
$$;
revoke all on function public.bottle_photo_paths_of(uuid) from public, anon, authenticated;
grant execute on function public.bottle_photo_paths_of(uuid) to service_role;

-- ---- 6. Retention of raw photos: a proposal, switched off ----------------------------------------------------------
-- How long the RAW photos of a contribution are kept once they have served: after a rejection, and after the picture
-- made from them was published. NULL = keep (today's behaviour), and both are NULL here. A period is at least 7 days,
-- so no value can mean "remove at once". Nobody but the database owner can write this table: not a signed-in person,
-- not the service role. Changing it is a later migration, decided by the owner.
create table private.bottle_photo_settings (
  id                       boolean primary key default true check (id),
  rejected_retention_days  int check (rejected_retention_days between 7 and 3650),
  published_retention_days int check (published_retention_days between 7 and 3650),
  set_at                   timestamptz not null default now()
);
insert into private.bottle_photo_settings (id) values (true);
alter table private.bottle_photo_settings enable row level security;
revoke all on private.bottle_photo_settings from public, anon, authenticated, service_role;

-- The contributions whose raw photos are past a period. A NULL period selects nothing of that kind.
--   rejected   counted from the review (or from sending, for a row without a review time)
--   published  status 'used' with a picture that is published now, counted from the later of publication and review
create function private.bottle_photo_retention_due(p_rejected_days int, p_published_days int)
  returns table (id uuid, kind text)
  language sql stable security definer set search_path = '' as $$
  select s.id, 'rejected'::text from public.bottle_photo_submissions s
   where p_rejected_days is not null and s.photos_purged_at is null and s.status = 'rejected'
     and coalesce(s.reviewed_at, s.created_at) < now() - make_interval(days => p_rejected_days)
  union all
  select s.id, 'published'::text from public.bottle_photo_submissions s
    join public.wine_bottle_art a on a.id = s.art_id and a.published_at is not null
   where p_published_days is not null and s.photos_purged_at is null and s.status = 'used'
     and greatest(a.published_at, coalesce(s.reviewed_at, a.published_at))
         < now() - make_interval(days => p_published_days)
$$;
revoke all on function private.bottle_photo_retention_due(int, int) from public, anon, authenticated, service_role;

-- The dry run: what is configured, how many contributions and photos are due under it, and (for deciding on a
-- period before one is set) how many would be due under the periods given. Reads only.
create function public.bottle_photo_retention_report(p_rejected_days int, p_published_days int)
  returns jsonb language sql stable security definer set search_path = '' as $$
  with cfg as (select rejected_retention_days as r, published_retention_days as p
                 from private.bottle_photo_settings where id),
  due as (select d.* from cfg, private.bottle_photo_retention_due(cfg.r, cfg.p) d),
  pre as (select d.* from private.bottle_photo_retention_due(
            case when p_rejected_days between 7 and 3650 then p_rejected_days end,
            case when p_published_days between 7 and 3650 then p_published_days end) d),
  photos as (select i.submission_id, count(*) as n from public.bottle_photo_images i group by 1)
  select jsonb_build_object(
    'configured', (select jsonb_build_object('rejectedDays', cfg.r, 'publishedDays', cfg.p) from cfg),
    'due', jsonb_build_object(
      'rejected', (select count(*) from due where kind = 'rejected'),
      'published', (select count(*) from due where kind = 'published'),
      'photos', (select coalesce(sum(ph.n), 0) from due join photos ph on ph.submission_id = due.id)),
    'preview', jsonb_build_object(
      'rejected', (select count(*) from pre where kind = 'rejected'),
      'published', (select count(*) from pre where kind = 'published'),
      'photos', (select coalesce(sum(ph.n), 0) from pre join photos ph on ph.submission_id = pre.id)))
$$;

-- The purge itself, for at most p_limit contributions that are due under the CONFIGURED periods (never under a
-- period the caller names): their photo rows go (with the hashes), the contribution is marked, and the file paths
-- come back for the server to remove. With both periods NULL this changes nothing and returns nothing. The
-- contribution's record (who, which wine, status, points, the picture it was used for) stays.
create function public.purge_bottle_photo_raws(p_limit int)
  returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  r int; p int;
  ids uuid[];
  paths text[];
begin
  select rejected_retention_days, published_retention_days into r, p from private.bottle_photo_settings where id;
  if r is null and p is null then
    return jsonb_build_object('enabled', false, 'purged', 0, 'paths', '[]'::jsonb);
  end if;
  select coalesce(array_agg(x.id), '{}') into ids from (
    select s.id from private.bottle_photo_retention_due(r, p) d
      join public.bottle_photo_submissions s on s.id = d.id
     order by s.created_at, s.id
     limit least(greatest(coalesce(p_limit, 0), 0), 500)
     for update of s skip locked) x;
  select coalesce(array_agg(distinct y.p), '{}') into paths from (
    select s.photo_path as p from public.bottle_photo_submissions s where s.id = any (ids)
    union
    select i.photo_path from public.bottle_photo_images i where i.submission_id = any (ids)) y;
  delete from public.bottle_photo_images where submission_id = any (ids);
  update public.bottle_photo_submissions set photos_purged_at = now() where id = any (ids);
  return jsonb_build_object('enabled', true, 'purged', coalesce(array_length(ids, 1), 0), 'paths', to_jsonb(paths));
end $$;

do $$
declare f text;
begin
  foreach f in array array['public.bottle_photo_retention_report(int, int)',
                           'public.purge_bottle_photo_raws(int)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;
