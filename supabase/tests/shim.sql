-- =====================================================================
-- Minimal Supabase shim for running the migrations on PLAIN Postgres (no Docker).
-- NOT used against a real Supabase stack — there the platform provides all of this.
-- It deliberately reproduces the permissive defaults of "Automatically expose new tables = ON"
-- (broad default privileges for anon/authenticated/service_role) so the tests prove that our
-- migrations neutralise them and the privilege posture is identical either way.
-- =====================================================================
create role anon          nologin;
create role authenticated nologin;
create role service_role  nologin bypassrls;

create schema auth;
create table auth.users (
  id                uuid primary key,
  email             text,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  last_sign_in_at   timestamptz,
  -- as GoTrue keeps them: when the account was made, and when its e-mail address was confirmed (null: not yet)
  created_at        timestamptz default now(),
  email_confirmed_at timestamptz,
  -- the rest of what 0093 reads to tell an unfinished account apart, as GoTrue keeps them (confirmed_at is generated)
  phone_confirmed_at timestamptz,
  confirmed_at      timestamptz generated always as (least(email_confirmed_at, phone_confirmed_at)) stored,
  invited_at        timestamptz,
  updated_at        timestamptz,
  confirmation_sent_at timestamptz,
  recovery_sent_at  timestamptz,
  email_change_sent_at timestamptz,
  reauthentication_sent_at timestamptz,
  is_anonymous      boolean not null default false,
  is_sso_user       boolean not null default false,
  deleted_at        timestamptz,
  -- a change of address or phone under way, the phone number, and how Auth made the account (app metadata)
  email_change      text default '',
  phone             text unique,
  phone_change      text default '',
  raw_app_meta_data jsonb,
  -- an administrator's marks on an account, as GoTrue keeps them (0093 keeps every account with one)
  banned_until      timestamptz,
  role              varchar(255),
  aud               varchar(255),
  is_super_admin    boolean
);
-- GoTrue's identities: one per way of signing in ('email', 'apple', 'google', ...), only the columns migrations read.
create table auth.identities (
  id            uuid primary key default gen_random_uuid(),
  provider_id   text not null,
  user_id       uuid not null references auth.users on delete cascade,
  identity_data jsonb not null default '{}'::jsonb,
  provider      text not null,
  created_at    timestamptz default now()
);
-- GoTrue's sign-in sessions (the session_id of an access token), only the columns migrations read.
create table auth.sessions (
  id         uuid primary key,
  user_id    uuid not null references auth.users on delete cascade,
  created_at timestamptz default now(),
  not_after  timestamptz
);
-- Same lookup order as GoTrue's auth.uid(): modern JSON claims first, legacy single claim as fallback.
create function auth.uid() returns uuid language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;

grant usage on schema public to anon, authenticated, service_role;

-- What "Automatically expose new tables" does: grant everything by default.
alter default privileges in schema public grant all on tables    to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

create schema storage;
create table storage.buckets (
  id                 text primary key,
  name               text not null,
  owner              uuid,
  public             boolean default false,
  file_size_limit    bigint,
  allowed_mime_types text[],
  created_at         timestamptz default now(),
  updated_at         timestamptz default now()
);
create table storage.objects (
  id         uuid primary key default gen_random_uuid(),
  bucket_id  text references storage.buckets (id),
  name       text,
  owner      uuid,
  metadata   jsonb,
  created_at timestamptz default now(),
  unique (bucket_id, name)
);
alter table storage.objects enable row level security;
create function storage.foldername(name text) returns text[] language plpgsql as $$
declare _parts text[];
begin
  select string_to_array(name, '/') into _parts;
  return _parts[1:array_length(_parts, 1) - 1];
end $$;
grant usage on schema storage to anon, authenticated, service_role;
grant select, insert, update, delete on storage.objects to authenticated, service_role;
grant select on storage.buckets to authenticated;
grant all on storage.buckets to service_role;
grant execute on function storage.foldername(text) to anon, authenticated, service_role;

-- Supabase puts `extensions` on every API role's search_path.
alter role anon          set search_path = public, extensions;
alter role authenticated set search_path = public, extensions;
alter role service_role  set search_path = public, extensions;
