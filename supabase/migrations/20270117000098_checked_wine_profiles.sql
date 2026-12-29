-- Checked wine profiles that everyone with exactly the same wine may use: STORAGE ONLY. Nothing calls this yet, nobody
-- sees anything of it, and no existing function, policy or right changes: two private tables, four columns that are empty,
-- and functions for the server's service role (docs/MIGRATIONS.md, "Release 0098").
--
-- The rules are in packages/domain (checked-identity.ts, shared-profile.ts): when two wines are exactly the same, and what
-- of a researched profile may go to strangers. This keeps what they decided, and repeats what SQL can check cheaply, so
-- that a mistake in the server shares nothing by itself.
--
-- - One row per exact wine: every part of the identity is in the key, and a missing part is not allowed or says that it is
--   missing. English and Dutch stand in the same row, so one withdrawal ends both and the next scan cannot bring it back.
-- - No household, person, bottle, photo, price or scan is in either table, and no function answers who uses a profile.
-- - Nothing lists or searches profiles. Somebody who has that very bottle in their cellar finds its profile, nobody else.
-- - What the server read on the label stays with the photo it was read on (bottle_images), until the profile was shared or
--   refused, and is gone with that photo: a person's account deletion and a household's deletion take it along by themselves.
-- - A wine is shared once it is known from outside one household: an outside record names it, or a second household without
--   a common member scanned exactly the same wine. Until then the first household's own row holds a fingerprint, no words:
--   what somebody printed on a label for a birthday is not kept for others. (Proposed, not decided:
--   docs/RECOGNITION-ROADMAP.md. All of it is one commit, to be taken out in one step.)
--
-- Waiting for a table lock is bounded: a busy table aborts the step cleanly, to be retried. How long the locks are then held
-- is not: the checks on the new columns read both tables once. It is measured on staging first (the runbook).
set local lock_timeout = '5s';

-- ---- 1. The identity -------------------------------------------------------------------------------------------------

-- One fingerprint of the whole identity, for an index and for the places that may not hold its words.
create function private.checked_identity_key(
  p_rules int, p_producer text, p_name text, p_country text, p_place text, p_type public.wine_type, p_colour text,
  p_vintage text, p_volume_ml int, p_release text
) returns text language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(
    jsonb_build_array(p_rules, p_producer, p_name, p_country, p_place, p_type, p_colour, p_vintage, p_volume_ml, p_release)::text,
    'UTF8')), 'hex')
$$;

create table private.checked_wine_profiles (
  id             uuid primary key default gen_random_uuid(),
  -- the identity as the domain compares it (CheckedWineIdentity.match), made by these IDENTITY_RULES
  identity_rules int  not null check (identity_rules >= 1),
  producer       text not null check (char_length(producer) between 1 and 240),
  name           text not null check (char_length(name) between 1 and 400),
  country_code   text not null check (country_code ~ '^[A-Z]{2}$'),
  place          text not null check (char_length(place) between 1 and 320),
  wine_type      public.wine_type not null,
  colour         text not null check (colour in ('red', 'white', 'rose', 'orange')),
  -- said to be non-vintage, never "no year was read"
  vintage        text not null check (vintage ~ '^(nv|1[89]\d\d|20\d\d)$'),
  volume_ml      int  not null check (volume_ml between 100 and 30000),
  -- null: no release is known, which is another wine than one with a release
  release        text check (char_length(release) between 1 and 200),
  identity_key   text not null unique generated always as (private.checked_identity_key(
    identity_rules, producer, name, country_code, place, wine_type, colour, vintage, volume_ml, release)) stored,
  -- the same wine whatever the version of the identity rules: a withdrawal counts for all of them
  wine_key       text not null generated always as (private.checked_identity_key(
    0, producer, name, country_code, place, wine_type, colour, vintage, volume_ml, release)) stored,
  -- PublicWineProfile per language
  profile_en     jsonb check (profile_en is null or (jsonb_typeof(profile_en) = 'object' and pg_column_size(profile_en) < 8192)),
  profile_nl     jsonb check (profile_nl is null or (jsonb_typeof(profile_nl) = 'object' and pg_column_size(profile_nl) < 8192)),
  revision       int not null default 1 check (revision >= 1),
  -- withdrawn: no text is left, and no text may come back until the row is deleted by hand (the runbook)
  withdrawn_at   timestamptz,
  created_at     timestamptz not null default clock_timestamp(),
  updated_at     timestamptz not null default clock_timestamp(),
  constraint checked_wine_profiles_withdrawn_or_said
    check ((withdrawn_at is not null) = (profile_en is null and profile_nl is null))
);
create index checked_wine_profiles_wine_idx on private.checked_wine_profiles (wine_key);
alter table private.checked_wine_profiles enable row level security;
revoke all on private.checked_wine_profiles from public, anon, authenticated, service_role;

-- Who is making a profile right now (as 0039 and 0087): fingerprints and a token, no words and no person.
create table private.checked_profile_claims (
  identity_key text not null check (identity_key ~ '^[0-9a-f]{64}$'),
  language     text not null check (language in ('en', 'nl')),
  expires_at   timestamptz not null,
  token        uuid not null,
  primary key (identity_key, language)
);
alter table private.checked_profile_claims enable row level security;
revoke all on private.checked_profile_claims from public, anon, authenticated, service_role;

-- ---- 2. Columns ------------------------------------------------------------------------------------------------------
-- No right is given: people have rights per column to write in these tables, and none to these. Their own household can
-- read them, as it reads the rest of the row.

-- The reading waits here because the profile is not made in the scan's request: the person first confirms the wine, in
-- another request, and the profile is made after that one has answered, or later still, on a tap. What a client sends back
-- as "read" would be the client's word.
alter table public.bottle_images
  add column label_reading jsonb
    check (label_reading is null or (jsonb_typeof(label_reading) = 'object' and pg_column_size(label_reading) < 8192));
comment on column public.bottle_images.label_reading is
  'What the server itself read on this label ({facts, text}), only for the check before its wine profile is shared. Emptied '
  'once that profile is shared or refused; gone with the photo.';

alter table public.vintage_insights
  add column checked_profile_id uuid references private.checked_wine_profiles on delete set null,
  add column checked_identity   text check (checked_identity ~ '^[0-9a-f]{64}$'),
  add column checked_wine       text check (checked_wine ~ '^[0-9a-f]{64}$'),
  add constraint vintage_insights_checked_whole
    check (num_nonnulls(checked_profile_id, checked_identity) <= 1
           and (num_nonnulls(checked_profile_id, checked_identity) = 0 or checked_wine is not null));
create index vintage_insights_checked_profile_idx on public.vintage_insights (checked_profile_id) where checked_profile_id is not null;
create index vintage_insights_checked_identity_idx on public.vintage_insights (checked_identity) where checked_identity is not null;
comment on column public.vintage_insights.checked_identity is
  'Fingerprint of the exact wine this household scanned and may share, while it is not known from outside this household: '
  'the wine_key, the same under every version of the identity rules.';
comment on column public.vintage_insights.checked_profile_id is
  'The shared profile this household uses for this vintage. Only read through household_checked_wine_profile(), which checks '
  'each time that it still counts.';
comment on column public.vintage_insights.checked_wine is
  'Fingerprint of the household''s wine as it was then. After an edit, a rename or a merge it differs, and the link no longer counts.';

-- ---- 3. Checks -------------------------------------------------------------------------------------------------------

-- Exactly these keys, no more and no fewer.
create function private.has_exactly(p jsonb, p_keys text[]) returns boolean
  language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p) = 'object'
              then p ?& p_keys and (select count(*) from jsonb_object_keys(p)) = cardinality(p_keys)
              else false end
$$;

-- An identity as the server sends it, as a row that is not stored. Anything missing, extra, too long or odd is refused.
create function private.read_checked_identity(p jsonb) returns private.checked_wine_profiles
  language plpgsql stable set search_path = '' as $$
declare
  r private.checked_wine_profiles;
  t text;
begin
  if not coalesce(private.has_exactly(p, array['rules', 'producer', 'name', 'country', 'place', 'type', 'colour', 'vintage',
                                               'volumeMl', 'release']), false) then
    raise exception 'invalid_identity' using errcode = '22023';
  end if;
  foreach t in array array['producer', 'name', 'country', 'place', 'type', 'colour'] loop
    if jsonb_typeof(p -> t) <> 'string' then raise exception 'invalid_identity' using errcode = '22023'; end if;
  end loop;
  if jsonb_typeof(p -> 'rules') <> 'number' or p ->> 'rules' !~ '^[1-9]\d{0,3}$'
     or jsonb_typeof(p -> 'volumeMl') <> 'number' or p ->> 'volumeMl' !~ '^[1-9]\d{2,4}$'
     or jsonb_typeof(p -> 'vintage') not in ('number', 'string') or p ->> 'vintage' !~ '^(nv|1[89]\d\d|20\d\d)$'
     or jsonb_typeof(p -> 'release') not in ('string', 'null')
     or not (p ->> 'type' = any (enum_range(null::public.wine_type)::text[]))
     or p ->> 'colour' not in ('red', 'white', 'rose', 'orange')
     or (p ->> 'type' in ('red', 'white', 'rose', 'orange') and p ->> 'type' <> p ->> 'colour') then
    raise exception 'invalid_identity' using errcode = '22023';
  end if;
  foreach t in array array['producer', 'name', 'place', 'release'] loop
    -- as the domain normalises: in small letters, single spaces, nothing around it
    if p ->> t is not null and (p ->> t = '' or p ->> t <> lower(p ->> t) or p ->> t <> btrim(p ->> t)
                                or p ->> t ~ '\s\s|[[:cntrl:]]'
                                -- as the table's own checks
                                or char_length(p ->> t) > case t when 'producer' then 240 when 'name' then 400
                                                                 when 'place' then 320 else 200 end) then
      raise exception 'invalid_identity' using errcode = '22023';
    end if;
  end loop;
  r.identity_rules := (p ->> 'rules')::int;
  r.producer := p ->> 'producer';
  r.name := p ->> 'name';
  r.country_code := p ->> 'country';
  r.place := p ->> 'place';
  r.wine_type := (p ->> 'type')::public.wine_type;
  r.colour := p ->> 'colour';
  r.vintage := p ->> 'vintage';
  r.volume_ml := (p ->> 'volumeMl')::int;
  r.release := p ->> 'release';
  r.identity_key := private.checked_identity_key(r.identity_rules, r.producer, r.name, r.country_code, r.place, r.wine_type,
                                                 r.colour, r.vintage, r.volume_ml, r.release);
  r.wine_key := private.checked_identity_key(0, r.producer, r.name, r.country_code, r.place, r.wine_type, r.colour, r.vintage,
                                             r.volume_ml, r.release);
  return r;
end $$;

-- A name as the database normalises names, without the wine's own vintage in it.
create function private.checked_words(p_text text, p_vintage text) returns text
  language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(' ' || private.normalize_text(p_text) || ' ',
                              case when p_vintage = 'nv' then ' (nv|n v|non vintage) ' else ' ' || p_vintage || ' ' end, ' ', 'g'))
$$;

-- Whether every word of an identity's place stands in this region or appellation.
create function private.checked_place_in(p_place text, p_region text, p_appellation text) returns boolean
  language sql immutable set search_path = '' as $$
  select string_to_array(p_place, ' ')
         <@ string_to_array(private.normalize_text(concat_ws(' ', p_region, p_appellation)), ' ')
$$;

-- Fingerprint of what a household's wine says it is.
create function private.checked_wine_print(p_vintage_id uuid) returns text
  language sql stable security definer set search_path = '' as $$
  select encode(sha256(convert_to(jsonb_build_array(
           private.normalize_text(pr.name), private.normalize_text(w.name), w.wine_type, w.country_code,
           private.normalize_text(w.region), private.normalize_text(w.appellation), v.year)::text, 'UTF8')), 'hex')
    from public.wine_vintages v
    join public.wines w on w.id = v.wine_id
    join public.producers pr on pr.id = w.producer_id
   where v.id = p_vintage_id
$$;

-- The bottle this is about: the person is a member now, the bottle is in that household, and it is this wine by everything
-- the database knows of it: a wine without a country is none, and each word of the place stands in its region or appellation
-- (which of them, and what is a legal word, only the domain knows). p_share: they also want to share it, which takes a bottle
-- they added and a photo they took themselves, and their permission in the wording the server names.
-- refusal: null when all of that holds, or not_this_wine (also when the database cannot compare the words: "Californië" for
-- "California"), not_own_scan or no_permission.
-- wine_print: the fingerprint of the wine that was compared, from the same look at it. A link is made with this one, never
-- with one taken later: when somebody corrects the wine in between, the link does not fit it and does not count.
create function private.checked_bottle(
  p_actor uuid, p_household_id uuid, p_bottle_id uuid, r private.checked_wine_profiles, p_share boolean, p_text_version text,
  out image_id uuid, out vintage_id uuid, out wine_print text, out refusal text
) language plpgsql stable security definer set search_path = '' as $$
declare
  own boolean;
begin
  if not exists (select 1 from public.household_members m where m.household_id = p_household_id and m.user_id = p_actor) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  select i.id, b.vintage_id, private.checked_wine_print(b.vintage_id), coalesce(b.added_by = p_actor and i.created_by = p_actor, false)
    into image_id, vintage_id, wine_print, own
    from public.bottles b
    join public.wine_vintages v on v.id = b.vintage_id
    join public.wines w on w.id = v.wine_id
    join public.producers pr on pr.id = w.producer_id
    left join public.bottle_images i on i.id = b.front_image_id and i.household_id = b.household_id
   where b.id = p_bottle_id and b.household_id = p_household_id
     and coalesce(v.year::text, 'nv') = r.vintage
     and b.format_ml = r.volume_ml
     and w.wine_type = r.wine_type
     and w.country_code = r.country_code
     and private.checked_place_in(r.place, w.region, w.appellation)
     and private.normalize_text(pr.name) = private.normalize_text(r.producer)
     and private.checked_words(w.name, r.vintage) = private.checked_words(r.name, r.vintage);
  if not found then
    refusal := 'not_this_wine';
  elsif p_share and not own then
    refusal := 'not_own_scan';
  elsif p_share and not exists (select 1 from public.ai_consents c
                                 where c.user_id = p_actor and c.purpose = 'wine' and c.withdrawn_at is null
                                   and c.text_version = p_text_version) then
    refusal := 'no_permission';
  end if;
end $$;

-- A profile that may be stored: the list of PublicWineProfileSchema and nothing beside it, about this wine, in this language.
create function private.assert_checked_profile(p jsonb, p_language text, r private.checked_wine_profiles) returns void
  language plpgsql stable set search_path = '' as $$
declare
  ok boolean;
begin
  ok := private.has_exactly(p, array[
          'identityRules', 'profileRules', 'profileVersion', 'language', 'wine', 'summary', 'style', 'tasting', 'aging', 'grapes',
          'abvPercent', 'serving', 'decantMinutes', 'drinkWindow', 'structure', 'flavors', 'pairings', 'pairingKinds', 'sources',
          'basis'])
        and private.has_exactly(p -> 'wine', array['producer', 'name', 'countryCode', 'region', 'appellation', 'type', 'colour',
                                                   'vintage', 'volumeMl', 'release'])
        and private.has_exactly(p -> 'structure', array['body', 'tannin', 'sweetness', 'acidity'])
        and (p -> 'serving' = 'null' or private.has_exactly(p -> 'serving', array['minC', 'maxC']))
        and (p -> 'drinkWindow' = 'null' or private.has_exactly(p -> 'drinkWindow', array['from', 'until']))
        and jsonb_typeof(p -> 'basis') = 'object'
        and jsonb_typeof(p -> 'summary') = 'string' and char_length(p ->> 'summary') between 1 and 700
        and jsonb_typeof(p -> 'style') in ('string', 'null') and coalesce(char_length(p ->> 'style'), 1) between 1 and 200
        and jsonb_typeof(p -> 'tasting') in ('string', 'null') and coalesce(char_length(p ->> 'tasting'), 1) between 1 and 500
        and jsonb_typeof(p -> 'aging') in ('string', 'null') and coalesce(char_length(p ->> 'aging'), 1) between 1 and 400
        and p ->> 'profileRules' ~ '^[1-9]\d{0,3}$' and p ->> 'profileVersion' ~ '^[1-9]\d{0,3}$'
        and p ->> 'language' = p_language
        and pg_column_size(p) < 8192;
  if ok is not true then raise exception 'invalid_profile' using errcode = '22023'; end if;

  select bool_and(jsonb_typeof(p -> l.key) = 'array') into ok
    from unnest(array['grapes', 'flavors', 'pairings', 'pairingKinds', 'sources']) as l(key);
  if ok is not true then raise exception 'invalid_profile' using errcode = '22023'; end if;
  ok := jsonb_array_length(p -> 'grapes') <= 8 and jsonb_array_length(p -> 'flavors') <= 5
        and jsonb_array_length(p -> 'pairings') <= 6 and jsonb_array_length(p -> 'pairingKinds') <= 6
        and jsonb_array_length(p -> 'sources') between 1 and 5
        and not exists (select 1 from jsonb_array_elements((p -> 'grapes') || (p -> 'pairings') || (p -> 'pairingKinds')) e
                         where jsonb_typeof(e) <> 'string' or char_length(e #>> '{}') not between 1 and 80)
        and not exists (select 1 from jsonb_array_elements(p -> 'flavors') e
                         where private.has_exactly(e, array['group', 'notes']) is not true
                            or (jsonb_typeof(e -> 'group') = 'string' and e ->> 'group' ~ '^[a-z_]{1,40}$') is not true
                            or case when jsonb_typeof(e -> 'notes') = 'array'
                                    then jsonb_array_length(e -> 'notes') not between 1 and 6
                                         or exists (select 1 from jsonb_array_elements(e -> 'notes') n
                                                     where jsonb_typeof(n) <> 'string' or char_length(n #>> '{}') not between 1 and 40)
                                    else true end)
        and not exists (select 1 from jsonb_each(p -> 'structure') e
                         where e.value <> 'null' and (jsonb_typeof(e.value) = 'number' and e.value::text ~ '^[1-5]$') is not true)
        and case jsonb_typeof(p -> 'abvPercent') when 'null' then true
                 when 'number' then (p ->> 'abvPercent')::numeric between 0.5 and 25 else false end
        and case jsonb_typeof(p -> 'decantMinutes') when 'null' then true
                 when 'number' then (p ->> 'decantMinutes')::numeric between 0 and 240
                                    and (p ->> 'decantMinutes')::numeric % 1 = 0 else false end
        and case when p -> 'serving' = 'null' then true
                 when jsonb_typeof(p #> '{serving,minC}') = 'number' and jsonb_typeof(p #> '{serving,maxC}') = 'number'
                 then 4 <= (p #>> '{serving,minC}')::numeric and (p #>> '{serving,maxC}')::numeric <= 20
                      and (p #>> '{serving,minC}')::numeric <= (p #>> '{serving,maxC}')::numeric
                 else false end
        and jsonb_typeof(p #> '{wine,producer}') = 'string' and jsonb_typeof(p #> '{wine,name}') = 'string'
        and jsonb_typeof(p #> '{wine,release}') in ('string', 'null')
        and jsonb_typeof(p #> '{wine,region}') in ('string', 'null')
        and coalesce(char_length(p #>> '{wine,region}'), 1) between 1 and 120
        and jsonb_typeof(p #> '{wine,appellation}') in ('string', 'null')
        and coalesce(char_length(p #>> '{wine,appellation}'), 1) between 1 and 160
        -- pages anyone may open: no name, port or number for a site, nothing behind a "?"
        and not exists (select 1 from jsonb_array_elements(p -> 'sources') e
                         where private.has_exactly(e, array['name', 'url']) is not true
                            or coalesce(char_length(e ->> 'name'), 0) not between 1 and 80 or char_length(e ->> 'url') > 500
                            or (e ->> 'url' ~ '^https://([a-z0-9-]+\.)+[a-z][a-z0-9-]+(/[^?#@\s<>]*)?$') is not true)
        and not exists (select 1 from jsonb_each(p -> 'basis') e
                         where private.has_exactly(e.value, array['status', 'reason']) is not true
                            -- IDENTITY_FIELDS and PROFILE_FIELDS
                            or not (e.key = any (array[
                                 'producer', 'name', 'type', 'colour', 'country', 'place', 'vintage', 'size', 'release',
                                 'region', 'appellation', 'grapes', 'abv', 'serving', 'decanting', 'drinkWindow', 'body', 'tannin',
                                 'sweetness', 'acidity', 'flavors', 'pairings', 'pairingKinds', 'summary', 'style', 'tasting',
                                 'aging', 'sources']))
                            or (e.value ->> 'status' in ('confirmed', 'supported', 'estimate')) is not true
                            or (e.value ->> 'reason' ~ '^[a-z_]{1,40}$') is not true)
        -- plain text: the domain's list is longer (public-text.ts)
        and (p - 'sources')::text !~* '[<>@`]|https?:|www\.';
  if ok is not true then raise exception 'invalid_profile' using errcode = '22023'; end if;

  ok := p ->> 'identityRules' = r.identity_rules::text
        and p #>> '{wine,countryCode}' = r.country_code
        and p #>> '{wine,type}' = r.wine_type::text
        and p #>> '{wine,colour}' = r.colour
        and p #>> '{wine,vintage}' = r.vintage
        and p #>> '{wine,volumeMl}' = r.volume_ml::text
        and private.normalize_text(p #>> '{wine,producer}') = private.normalize_text(r.producer)
        and private.checked_words(p #>> '{wine,name}', r.vintage) = private.checked_words(r.name, r.vintage)
        and private.normalize_text(p #>> '{wine,release}') = private.normalize_text(r.release)
        and private.checked_place_in(r.place, p #>> '{wine,region}', p #>> '{wine,appellation}')
        -- a window begins with the harvest at the earliest, and a wine without one has none
        and (p -> 'drinkWindow' = 'null'
             or (r.vintage <> 'nv' and p #>> '{drinkWindow,from}' ~ '^\d{4}$' and p #>> '{drinkWindow,from}' >= r.vintage
                 and p #>> '{drinkWindow,until}' ~ '^\d{4}$' and p #>> '{drinkWindow,until}' > p #>> '{drinkWindow,from}'));
  if ok is not true then raise exception 'profile_of_another_wine' using errcode = '22023'; end if;
end $$;

-- Whether this exact wine was withdrawn, under whatever version of the identity rules.
create function private.checked_withdrawn(p_wine_key text) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from private.checked_wine_profiles c where c.wine_key = p_wine_key and c.withdrawn_at is not null)
$$;

-- One publication or withdrawal at a time per wine, whatever the version of the identity rules. Taken before any row.
create function private.lock_checked_wine(p_wine_key text) returns void
  language sql volatile security definer set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('cellr.checked_profile:' || p_wine_key, 0))
$$;

-- The profile in a language, when it was checked by rules at least this new and this wine was not withdrawn, not even under
-- other identity rules. Every reader takes a profile from here.
create function private.checked_profile_in(c private.checked_wine_profiles, p_language text, p_rules int) returns jsonb
  language sql stable security definer set search_path = '' as $$
  select x.profile from (select case p_language when 'en' then c.profile_en when 'nl' then c.profile_nl end as profile) x
   where (x.profile ->> 'profileRules')::int >= p_rules and not private.checked_withdrawn(c.wine_key)
$$;

create function private.assert_checked_language(p_language text) returns void
  language plpgsql immutable set search_path = '' as $$
begin
  if p_language is null or p_language not in ('en', 'nl') then raise exception 'unknown language' using errcode = '22023'; end if;
end $$;

revoke all on function
  private.checked_identity_key(int, text, text, text, text, public.wine_type, text, text, int, text),
  private.has_exactly(jsonb, text[]), private.read_checked_identity(jsonb), private.checked_words(text, text),
  private.checked_place_in(text, text, text),
  private.checked_wine_print(uuid),
  private.checked_bottle(uuid, uuid, uuid, private.checked_wine_profiles, boolean, text),
  private.assert_checked_profile(jsonb, text, private.checked_wine_profiles),
  private.checked_withdrawn(text), private.lock_checked_wine(text),
  private.checked_profile_in(private.checked_wine_profiles, text, int),
  private.assert_checked_language(text)
  from public, anon, authenticated, service_role;

-- ---- 4. The server's functions ---------------------------------------------------------------------------------------

-- Keeps what the server read on a photo this person took, or empties it again (null). True = done.
create function public.record_label_reading(p_actor uuid, p_household_id uuid, p_image_id uuid, p_reading jsonb)
  returns boolean language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_reading is not null and (private.has_exactly(p_reading, array['facts', 'text'])
                                and jsonb_typeof(p_reading -> 'facts') = 'object'
                                and jsonb_typeof(p_reading -> 'text') = 'string'
                                and char_length(p_reading ->> 'text') <= 2000
                                and pg_column_size(p_reading) < 8192) is not true then
    raise exception 'invalid_reading' using errcode = '22023';
  end if;
  perform private.refuse_while_deleting(p_actor);
  update public.bottle_images i set label_reading = p_reading
   where i.id = p_image_id and i.household_id = p_household_id and i.created_by = p_actor
     and exists (select 1 from public.household_members m where m.household_id = p_household_id and m.user_id = p_actor);
  return found;
end $$;

-- The shared profile this household uses for a vintage, checked every time: it was not withdrawn, the household's wine is
-- still the wine it was, and all its bottles of that vintage are of the profile's size.
-- {"state": "ready", "id": …, "revision": …, "profile": {…}} or {"state": "none"}: then the household's own profile counts.
create function public.household_checked_wine_profile(p_actor uuid, p_household_id uuid, p_vintage_id uuid, p_language text,
                                                      p_rules int)
  returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  answer jsonb;
begin
  perform private.assert_checked_language(p_language);
  if not exists (select 1 from public.household_members m where m.household_id = p_household_id and m.user_id = p_actor) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  select jsonb_build_object('state', 'ready', 'id', c.id, 'revision', c.revision,
                            'profile', private.checked_profile_in(c, p_language, p_rules))
    into answer
    from public.vintage_insights i
    join private.checked_wine_profiles c on c.id = i.checked_profile_id
   where i.household_id = p_household_id and i.vintage_id = p_vintage_id
     and private.checked_profile_in(c, p_language, p_rules) is not null
     and i.checked_wine = private.checked_wine_print(i.vintage_id)
     and not exists (select 1 from public.bottles b
                      where b.household_id = i.household_id and b.vintage_id = i.vintage_id and b.format_ml <> c.volume_ml);
  return coalesce(answer, '{"state": "none"}'::jsonb);
end $$;

-- The exact lookup, for a bottle this household has: when there is a profile, the household uses it from now on. The answer
-- is that of household_checked_wine_profile, also "none" when the bottle does not agree with this identity, or
-- {"state": "withdrawn"}: then none is to be made either.
create function public.use_checked_wine_profile(p_actor uuid, p_household_id uuid, p_bottle_id uuid, p_identity jsonb,
                                                p_language text, p_rules int)
  returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  r private.checked_wine_profiles := private.read_checked_identity(p_identity);
  bottle record;
  pid uuid;
begin
  perform private.assert_checked_language(p_language);
  select * into bottle from private.checked_bottle(p_actor, p_household_id, p_bottle_id, r, false, null);
  if bottle.refusal is not null then return '{"state": "none"}'::jsonb; end if;
  if private.checked_withdrawn(r.wine_key) then return '{"state": "withdrawn"}'::jsonb; end if;
  select c.id into pid from private.checked_wine_profiles c
   where c.identity_key = r.identity_key and private.checked_profile_in(c, p_language, p_rules) is not null;
  if pid is null then return '{"state": "none"}'::jsonb; end if;
  insert into public.vintage_insights as i (household_id, vintage_id, checked_profile_id, checked_wine)
  values (p_household_id, bottle.vintage_id, pid, bottle.wine_print)
  on conflict (household_id, vintage_id) do update
     set checked_profile_id = excluded.checked_profile_id, checked_identity = null, checked_wine = excluded.checked_wine
   where (i.checked_profile_id, i.checked_wine) is distinct from (excluded.checked_profile_id, excluded.checked_wine);
  return public.household_checked_wine_profile(p_actor, p_household_id, bottle.vintage_id, p_language, p_rules);
end $$;

-- Before paying for a profile that is to be shared. Of any number of requests at once exactly one gets a token.
-- {"state": "granted", "token": …, "seconds": 300} pay, and publish or release with this token
-- {"state": "busy"} someone is making it now · {"state": "ready"} it is there: use it · {"state": "withdrawn"} never share it
-- {"state": "private"} the bottle does not agree with this identity, or it is not this person's to share (not their bottle and
-- photo, or no permission in this wording), or there is no reading of its front photo, without which publish_… refuses (a
-- publication empties it, so a second language takes a new scan): a profile may be made for this household only
create function public.claim_checked_wine_profile(p_actor uuid, p_household_id uuid, p_bottle_id uuid, p_identity jsonb,
                                                  p_language text, p_rules int, p_text_version text)
  returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  c_seconds constant int := 300;
  r private.checked_wine_profiles := private.read_checked_identity(p_identity);
  bottle record;
  v_got uuid;
begin
  perform private.assert_checked_language(p_language);
  perform private.refuse_while_deleting(p_actor);
  select * into bottle from private.checked_bottle(p_actor, p_household_id, p_bottle_id, r, true, p_text_version);
  if bottle.refusal is not null then return '{"state": "private"}'::jsonb; end if;
  if private.checked_withdrawn(r.wine_key) then return '{"state": "withdrawn"}'::jsonb; end if;
  -- Without a reading nothing can be published: no claim, so that nobody waits for it. What is there already may be used.
  if not exists (select 1 from public.bottle_images i where i.id = bottle.image_id and i.label_reading is not null) then
    return jsonb_build_object('state', case when exists (
      select 1 from private.checked_wine_profiles c
       where c.identity_key = r.identity_key and private.checked_profile_in(c, p_language, p_rules) is not null
    ) then 'ready' else 'private' end);
  end if;
  insert into private.checked_profile_claims as c (identity_key, language, expires_at, token)
  values (r.identity_key, p_language, clock_timestamp() + make_interval(secs => c_seconds), gen_random_uuid())
  on conflict (identity_key, language) do update
     set expires_at = clock_timestamp() + make_interval(secs => c_seconds), token = excluded.token
   where c.expires_at <= clock_timestamp()
  returning c.token into v_got;
  -- Looked at after the claim: whoever published has given its claim back in the same transaction, so what they made is
  -- seen here and never paid for again.
  if exists (select 1 from private.checked_wine_profiles c
              where c.identity_key = r.identity_key and private.checked_profile_in(c, p_language, p_rules) is not null) then
    delete from private.checked_profile_claims c
     where c.identity_key = r.identity_key and c.language = p_language and c.token = v_got;
    return '{"state": "ready"}'::jsonb;
  end if;
  -- claims nobody gave back, kept tidy without a schedule (as 0087)
  delete from private.checked_profile_claims c
   using (select o.identity_key, o.language from private.checked_profile_claims o
           where o.expires_at < clock_timestamp() - interval '1 day' limit 50 for update skip locked) old
   where c.identity_key = old.identity_key and c.language = old.language;
  if v_got is null then return '{"state": "busy"}'::jsonb; end if;
  return jsonb_build_object('state', 'granted', 'token', v_got, 'seconds', c_seconds);
end $$;

-- Gives a claim back without a profile: the check kept it private, or the call failed. Only its own token does.
create function public.release_checked_wine_profile(p_identity jsonb, p_language text, p_token uuid)
  returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  r private.checked_wine_profiles := private.read_checked_identity(p_identity);
begin
  delete from private.checked_profile_claims c
   where c.identity_key = r.identity_key and c.language = p_language and c.token = p_token;
  return found;
end $$;

-- Shares a profile that passed the check (checkSharedProfile). The household's own profile is stored before this.
-- "published": everyone with this wine gets it now · "kept": there was one already, by the same or newer rules
-- "waiting": not known from outside this household yet, so nothing of it is stored but the household's own fingerprint
-- "withdrawn": it may not be shared. These four empty the reading of the label.
-- "refused", with a reason: something here does not hold. Only the claim is given back, nothing else changed.
-- Any other failure (a deadlock, a timeout, a member who is leaving at this moment) is raised: nothing changed, the claim
-- neither, and the server may try again.
-- "claim_lost": it took too long, or this was never the holder: nothing changed.
-- p_known_outside: the server found this same wine in an outside record it may use.
create function public.publish_checked_wine_profile(
  p_actor uuid, p_household_id uuid, p_bottle_id uuid, p_identity jsonb, p_language text, p_token uuid, p_profile jsonb,
  p_text_version text, p_known_outside boolean
) returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  r private.checked_wine_profiles := private.read_checked_identity(p_identity);
  bottle record;
  pid uuid;
  answer text;
begin
  perform private.assert_checked_language(p_language);
  begin
    perform private.lock_checked_wine(r.wine_key);
    -- What this rests on is held until the end, and looked at only then: whoever deletes their account or household, leaves
    -- it or withdraws their permission did so before this and is found, or waits for this and comes after it.
    perform private.refuse_while_deleting(p_actor);
    perform 1 from public.households h where h.id = p_household_id for key share;
    -- "nowait": the last member who leaves takes the household along, and would wait for the line above
    perform 1 from public.household_members m where m.household_id = p_household_id and m.user_id = p_actor for key share nowait;
    perform 1 from public.ai_consents c where c.user_id = p_actor and c.purpose = 'wine' for share;
    select * into bottle from private.checked_bottle(p_actor, p_household_id, p_bottle_id, r, true, p_text_version);
    if bottle.refusal is not null then raise exception '%', bottle.refusal using errcode = 'P0001'; end if;
    perform private.assert_checked_profile(p_profile, p_language, r);
    delete from private.checked_profile_claims c
     where c.identity_key = r.identity_key and c.language = p_language and c.token = p_token and c.expires_at > clock_timestamp();
    if not found then return '{"state": "claim_lost"}'::jsonb; end if;
    update public.bottle_images i set label_reading = null where i.id = bottle.image_id and i.label_reading is not null;
    if not found then raise exception 'no_reading' using errcode = 'P0001'; end if;

    if private.checked_withdrawn(r.wine_key) then
      answer := 'withdrawn';
    elsif p_known_outside is not true
          and not exists (select 1 from private.checked_wine_profiles c where c.wine_key = r.wine_key)
          -- two households at once, one in each language, see each other: they take the lock above in turn
          -- only a publication leaves this fingerprint, so a wine that was typed and never scanned counts for nothing
          and not exists (
            select 1 from public.vintage_insights i
             where i.checked_identity = r.wine_key and i.household_id <> p_household_id
               and i.checked_wine = private.checked_wine_print(i.vintage_id)
               -- two households of one person are one opinion
               and not exists (select 1 from public.household_members a
                                join public.household_members b on b.user_id = a.user_id
                               where a.household_id = i.household_id and b.household_id = p_household_id)) then
      answer := 'waiting';
    else
      insert into private.checked_wine_profiles as c
             (identity_rules, producer, name, country_code, place, wine_type, colour, vintage, volume_ml, release,
              profile_en, profile_nl)
      values (r.identity_rules, r.producer, r.name, r.country_code, r.place, r.wine_type, r.colour, r.vintage, r.volume_ml, r.release,
              case when p_language = 'en' then p_profile end, case when p_language = 'nl' then p_profile end)
      on conflict (identity_key) do update
         set profile_en = coalesce(excluded.profile_en, c.profile_en), profile_nl = coalesce(excluded.profile_nl, c.profile_nl),
             revision = c.revision + 1, updated_at = clock_timestamp()
       where c.withdrawn_at is null
         and coalesce(((p_profile ->> 'profileRules')::int, (p_profile ->> 'profileVersion')::int)
                      > (((case p_language when 'en' then c.profile_en else c.profile_nl end) ->> 'profileRules')::int,
                         ((case p_language when 'en' then c.profile_en else c.profile_nl end) ->> 'profileVersion')::int), true)
      returning c.id into pid;
      answer := case when pid is null then 'kept' else 'published' end;
      if pid is null then
        select c.id into pid from private.checked_wine_profiles c where c.identity_key = r.identity_key and c.withdrawn_at is null;
        if pid is null then answer := 'withdrawn'; end if;   -- by hand, at this very moment
      end if;
    end if;

    if answer <> 'withdrawn' then
      update public.vintage_insights i
         set checked_profile_id = pid, checked_wine = bottle.wine_print,
             checked_identity = case when answer = 'waiting' then r.wine_key end
       where i.household_id = p_household_id and i.vintage_id = bottle.vintage_id and i.output is not null;
      if not found then raise exception 'no_own_profile' using errcode = 'P0001'; end if;
    end if;
    return jsonb_build_object('state', answer);
  exception when sqlstate '22023' or sqlstate '42501' or sqlstate 'P0001' then
    -- only what this function and its checks refuse themselves
    if sqlerrm <> all (array['account_deleting', 'not_a_member', 'not_this_wine', 'not_own_scan', 'no_permission', 'invalid_profile',
                             'profile_of_another_wine', 'no_reading', 'no_own_profile']) then
      raise;
    end if;
    -- all of the above is undone; the next one does not wait five minutes for a claim that leads nowhere
    delete from private.checked_profile_claims c
     where c.identity_key = r.identity_key and c.language = p_language and c.token = p_token;
    return jsonb_build_object('state', 'refused', 'reason', sqlerrm);
  end;
end $$;

-- An administrator takes a wine's profile back, in both languages, for every household at once, and with it those of the same
-- wine under other identity rules. The texts are deleted; the identity stays, so that no later scan shares this wine again.
-- The fingerprints of households that waited go too: once a withdrawal is ended, the wine has to be known from outside anew.
-- True = it was shared until now.
create function public.admin_withdraw_checked_wine_profile(p_profile_id uuid, p_reason text, p_actor uuid)
  returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  k text;
begin
  if p_reason is null or p_reason !~ '^[a-z_]{1,40}$' then raise exception 'invalid_reason' using errcode = '22023'; end if;
  select c.wine_key into k from private.checked_wine_profiles c where c.id = p_profile_id;
  if k is null then return false; end if;
  perform private.lock_checked_wine(k);
  update public.vintage_insights i set checked_identity = null where i.checked_identity = k;
  with gone as (
    update private.checked_wine_profiles c
       set withdrawn_at = clock_timestamp(), updated_at = clock_timestamp(), revision = c.revision + 1,
           profile_en = null, profile_nl = null
     where c.wine_key = k and c.withdrawn_at is null
    returning c.id, c.revision
  )
  insert into public.catalog_audit (action, detail, actor)
  select 'withdraw_checked_profile', jsonb_build_object('profile', g.id, 'reason', p_reason, 'revision', g.revision), p_actor
    from gone g;
  return found;
end $$;

revoke all on function
  public.record_label_reading(uuid, uuid, uuid, jsonb),
  public.household_checked_wine_profile(uuid, uuid, uuid, text, int),
  public.use_checked_wine_profile(uuid, uuid, uuid, jsonb, text, int),
  public.claim_checked_wine_profile(uuid, uuid, uuid, jsonb, text, int, text),
  public.release_checked_wine_profile(jsonb, text, uuid),
  public.publish_checked_wine_profile(uuid, uuid, uuid, jsonb, text, uuid, jsonb, text, boolean),
  public.admin_withdraw_checked_wine_profile(uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function
  public.record_label_reading(uuid, uuid, uuid, jsonb),
  public.household_checked_wine_profile(uuid, uuid, uuid, text, int),
  public.use_checked_wine_profile(uuid, uuid, uuid, jsonb, text, int),
  public.claim_checked_wine_profile(uuid, uuid, uuid, jsonb, text, int, text),
  public.release_checked_wine_profile(jsonb, text, uuid),
  public.publish_checked_wine_profile(uuid, uuid, uuid, jsonb, text, uuid, jsonb, text, boolean),
  public.admin_withdraw_checked_wine_profile(uuid, text, uuid)
  to service_role;
