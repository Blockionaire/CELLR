-- Accounts that were never finished are deleted after 7 days (docs/MIGRATIONS.md, "Release 0093"). Additive: two new
-- private functions and a daily pg_cron job; no table and no existing function changes, and it needs none of 0088 to
-- 0092 (only 0085's lease and last check, on main and applied).
--
-- 1. WHAT "UNFINISHED" IS. Someone asked for a sign-in code for an e-mail address (the apps sign up with an e-mail code:
--    signInWithOtp, shouldCreateUser), so Supabase Auth made an auth.users row and our trigger its empty profile, and no
--    code was ever entered. An account goes only when ALL of this holds, read from Supabase Auth's own columns:
--      - it has an e-mail address, and neither it nor a phone number was ever confirmed (email_confirmed_at,
--        phone_confirmed_at and confirmed_at, Auth's generated least of the two, are null);
--      - it never signed in (last_sign_in_at null) and has no session;
--      - it was never invited by Supabase Auth (invited_at null): an Auth invitation stays open until it is accepted,
--        which confirms the address, so such an account is never deleted here. CELLR's own household invitations are
--        codes made by a member, not addressed to anyone: they make no account;
--      - it is no anonymous, single sign-on or soft-deleted account, and every identity it has is Auth's 'email' one:
--        an account with an Apple or Google identity is kept, whatever its other columns say;
--      - the newest of the moments Auth records for it (made, changed, a confirmation, recovery, e-mail change or
--        reauthentication mail sent) is more than 7 days ago. Asking for a code again on day 6 is a repeated sign-up:
--        Auth keeps the same row and the same created_at, but sends a new confirmation and records when, so the 7 days
--        start again from that code. A code is valid at most a day (Auth's e-mail OTP expiry cannot be set above
--        86400 s), so no code that can still work is ever cut short;
--      - nothing anywhere points at it: no row in any table outside the auth schema with a foreign key to auth.users
--        or public.profiles (households, bottles, wishes, consents, rate counts, anything a later migration adds),
--        other than its own profile row; that profile has no photo and no household; no file in Storage is owned by it
--        or lies in a folder named after it; and 0085's last check (account_deletion_ready) says nothing is left.
--    Anyone who ever confirmed, signed in, has a household, bottles or any other data, or an open Auth invitation, is
--    therefore never deleted. The checks are read from the catalogue each time, so a new table with a foreign key to
--    a person is covered without a change here.
--
-- 2. HOW IT IS DELETED: the route of the account deletion in the app, without what has nothing to do. The app's route
--    (server/account/service.ts) takes the person's content out (0085's steps), runs 0085's last check, and then asks
--    Supabase Auth to delete the sign-in (auth.admin.deleteUser). Auth does that in one transaction: an audit-log
--    entry, then a plain DELETE of the auth.users row; identities and sessions go by their foreign keys, and so does
--    everything of ours that belongs to the person alone (the profile, by on delete cascade). For an unfinished account
--    there is no content to take out (that is the condition), and no file in Storage (also the condition, so Storage's
--    refusal to delete a user who owns files cannot occur and no file is left without an owner). What remains of the
--    route is the lease, the last check and the delete, and this does exactly those, per account, in the database:
--    0085's lease (private.account_deletions: from here on every write of this person's is refused), its last check
--    (account_deletion_ready: waits for writes under way, then counts what is left; ready or nothing happens), and the
--    same DELETE of the auth.users row that Auth runs, with the same cascades. Only Auth's audit-log entry is not
--    written; the job's own run history (cron.job_run_details) records how many went. Calling Auth's admin API from
--    the database instead would need the service role's key stored in the database and outgoing HTTP (pg_net): a
--    secret and a network path the database does not have now, for no difference in what is deleted.
--
-- 3. THE JOB, daily at 04:41 UTC by pg_cron: private.unfinished_accounts_purge(), at most 50 accounts a run (it looks at
--    no more than 500 candidates). Per account: its auth.users row is locked without waiting (FOR UPDATE SKIP LOCKED:
--    Auth locks it to confirm a code or sign in, and such an account is skipped this run), then its deletion lock
--    without waiting (0085's key; held by any write of the person's under way), and every condition is checked again
--    under both. Each account is its own sub-transaction: one that fails is undone alone and counted. Idempotent: an
--    account deleted is gone, one kept is looked at again the next day. Waiting for any lock is bounded (2 s).
--    private.unfinished_accounts_report(): the same rule, read-only, as counts by reason (no id, no address), for the
--    checks of the runbook.
--
-- Privileges: both functions are for the owner (the role the migrations are applied with, which pg_cron runs the job
-- as) only: no execute for public, anon, authenticated or service_role. security definer, search_path ''.
--
-- Rollback (nothing to repair; deleted accounts do not come back from this): select cron.unschedule('unfinished-
-- accounts-purge'); drop function private.unfinished_accounts_purge(int); drop function
-- private.unfinished_accounts_report(); drop function private.unfinished_account_reason(uuid); and a forward migration
-- that records it.
set local lock_timeout = '5s';

-- ---- 0. What this needs from Supabase Auth: its columns, and the right to delete a row ---------------------------
do $$
declare
  missing text;
begin
  select string_agg(c, ', ' order by c) into missing
    from unnest(array['email', 'email_confirmed_at', 'phone_confirmed_at', 'confirmed_at', 'last_sign_in_at',
                      'invited_at', 'created_at', 'updated_at', 'confirmation_sent_at', 'recovery_sent_at',
                      'email_change_sent_at', 'reauthentication_sent_at', 'is_anonymous', 'is_sso_user',
                      'deleted_at']) c
   where not exists (select 1 from pg_catalog.pg_attribute a
                      where a.attrelid = 'auth.users'::regclass and a.attname = c and a.attnum > 0
                        and not a.attisdropped);
  if missing is not null then
    raise exception 'auth.users has no column(s) %: unfinished accounts cannot be told apart safely', missing;
  end if;
  if to_regclass('auth.identities') is null or to_regclass('auth.sessions') is null then
    raise exception 'auth.identities or auth.sessions is missing: unfinished accounts cannot be told apart safely';
  end if;
  -- delete the row, and lock it first (FOR UPDATE needs the update right)
  if not has_table_privilege('auth.users', 'delete') or not has_table_privilege('auth.users', 'update')
     or not has_table_privilege('auth.identities', 'select') or not has_table_privilege('auth.sessions', 'select')
     or not has_table_privilege('storage.objects', 'select') then
    raise exception 'the role applying this (%) may not lock and delete rows of auth.users, or not read auth.identities, auth.sessions or storage.objects', current_user;
  end if;
end $$;

-- ---- 1. Why an account is kept (null: it is unfinished and may go) -----------------------------------------------
-- Cheap reasons first. Read-only. A null id or no such account: 'gone'.
create or replace function private.unfinished_account_reason(p_user uuid) returns text
  language plpgsql volatile security definer set search_path = '' as $$
declare
  u   record;
  r   record;
  hit boolean;
begin
  select a.email, a.email_confirmed_at, a.phone_confirmed_at, a.confirmed_at, a.last_sign_in_at, a.invited_at,
         a.is_anonymous, a.is_sso_user, a.deleted_at,
         greatest(a.created_at, a.updated_at, a.confirmation_sent_at, a.recovery_sent_at, a.email_change_sent_at,
                  a.reauthentication_sent_at, a.invited_at) as last_seen
    into u from auth.users a where a.id = p_user;
  if not found then return 'gone'; end if;
  if coalesce(pg_catalog.btrim(u.email), '') = '' then return 'no_email'; end if;
  if u.email_confirmed_at is not null or u.phone_confirmed_at is not null or u.confirmed_at is not null then
    return 'confirmed';
  end if;
  if u.last_sign_in_at is not null then return 'signed_in'; end if;
  if u.invited_at is not null then return 'invited'; end if;
  if coalesce(u.is_anonymous, false) or coalesce(u.is_sso_user, false) or u.deleted_at is not null then
    return 'other_kind';
  end if;
  if u.last_seen is null or u.last_seen > now() - interval '7 days' then return 'recent'; end if;
  if exists (select 1 from auth.identities i where i.user_id = p_user and i.provider is distinct from 'email') then
    return 'provider';
  end if;
  if exists (select 1 from auth.sessions s where s.user_id = p_user) then return 'session'; end if;
  if exists (select 1 from public.profiles p where p.id = p_user
                and (p.avatar_path is not null or p.active_household_id is not null)) then
    return 'data';
  end if;
  -- Files: owned by the person (owner, or owner_id where Storage has it), or in a folder named after them.
  if exists (select 1 from storage.objects o
              where o.owner = p_user or o.name like p_user::text || '/%') then
    return 'files';
  end if;
  if exists (select 1 from pg_catalog.pg_attribute a
              where a.attrelid = 'storage.objects'::regclass and a.attname = 'owner_id' and not a.attisdropped) then
    execute 'select exists (select 1 from storage.objects o where o.owner_id = $1)' into hit using p_user::text;
    if hit then return 'files'; end if;
  end if;
  -- Every foreign key to a person, outside Auth's own tables, except the profile's own row and 0085's lease.
  for r in
    select c.conrelid::regclass::text as rel, a.attname as col
      from pg_catalog.pg_constraint c
      join pg_catalog.pg_class t on t.oid = c.conrelid
      join pg_catalog.pg_namespace n on n.oid = t.relnamespace
      cross join lateral unnest(c.conkey, c.confkey) as k(own, ref)
      join pg_catalog.pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.own
      join pg_catalog.pg_attribute fa on fa.attrelid = c.confrelid and fa.attnum = k.ref
     where c.contype = 'f'
       and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
       and fa.attname = 'id'
       and n.nspname <> 'auth'
       and c.conrelid not in ('public.profiles'::regclass, 'private.account_deletions'::regclass)
     order by 1, 2
  loop
    execute pg_catalog.format('select exists (select 1 from %s x where x.%I = $1)', r.rel, r.col) into hit
      using p_user;
    if hit then return 'data'; end if;
  end loop;
  return null;
end $$;

-- ---- 2. The same rule as counts, read-only: for the runbook's checks --------------------------------------------
-- {"would_go": n, "kept": {"<reason>": n, ...}} over the accounts never confirmed and never signed in. No id, no
-- address. Reads every such account: a check by hand, not for the job.
create or replace function private.unfinished_accounts_report() returns jsonb
  language plpgsql volatile security definer set search_path = '' as $$
declare
  counts jsonb;
begin
  select coalesce(jsonb_object_agg(x.reason, x.n), '{}'::jsonb) into counts
    from (select coalesce(private.unfinished_account_reason(a.id), 'would_go') as reason, count(*) as n
            from auth.users a
           where a.email_confirmed_at is null and a.last_sign_in_at is null
           group by 1) x;
  return jsonb_build_object('would_go', coalesce((counts ->> 'would_go')::int, 0), 'kept', counts - 'would_go');
end $$;

-- ---- 3. The job ----------------------------------------------------------------------------------------------------
-- Deletes at most p_limit unfinished accounts, oldest first, and says how many of each outcome: deleted, kept (a reason
-- appeared on the second look), busy (being confirmed, signed in or written right now: next run) and failed (undone
-- alone, for example a lock not had within 2 s). No id, no address.
create or replace function private.unfinished_accounts_purge(p_limit int default 50) returns jsonb
  language plpgsql volatile security definer set search_path = '' set lock_timeout = '2s' as $$
declare
  v_user  uuid;
  n_gone  int := 0;
  n_kept  int := 0;
  n_busy  int := 0;
  n_fail  int := 0;
begin
  if p_limit is null or p_limit not between 1 and 200 then
    raise exception 'invalid_arguments' using errcode = '22023';
  end if;
  for v_user in
    select a.id from auth.users a
     where a.email_confirmed_at is null and a.phone_confirmed_at is null and a.last_sign_in_at is null
       and a.invited_at is null and a.created_at < now() - interval '7 days'
     order by a.created_at, a.id
     limit 500
  loop
    exit when n_gone >= p_limit;
    -- a first look without any lock: most accounts that stay, stay for a reason found here
    continue when private.unfinished_account_reason(v_user) is not null;
    begin
      -- Auth's row of the person first (Auth locks it to confirm a code or sign in), then their deletion lock (0085),
      -- both without waiting; then every condition again, under both
      perform 1 from auth.users a where a.id = v_user for update skip locked;
      if not found then
        n_busy := n_busy + 1;
        continue;
      end if;
      if not pg_catalog.pg_try_advisory_xact_lock(private.account_deletion_key(v_user)) then
        n_busy := n_busy + 1;
        continue;
      end if;
      if private.unfinished_account_reason(v_user) is not null then
        n_kept := n_kept + 1;
        continue;
      end if;
      -- 0085's route: the lease (every later write of the person's is refused), its last check, then the sign-in
      insert into private.account_deletions (user_id) values (v_user)
        on conflict (user_id) do update set seen_at = clock_timestamp();
      if not coalesce((public.account_deletion_ready(v_user) ->> 'ready')::boolean, false) then
        raise exception 'unfinished_account_not_ready' using errcode = 'P0001';
      end if;
      delete from auth.users a where a.id = v_user;
      n_gone := n_gone + 1;
    exception when others then
      n_fail := n_fail + 1;
    end;
  end loop;
  return jsonb_build_object('deleted', n_gone, 'kept', n_kept, 'busy', n_busy, 'failed', n_fail);
end $$;

-- ---- 4. Privileges: the owner only (and pg_cron, which runs the job as that role) ------------------------------
revoke all on function private.unfinished_account_reason(uuid), private.unfinished_accounts_report(),
  private.unfinished_accounts_purge(int)
  from public, anon, authenticated, service_role;

-- ---- 5. The schedule ---------------------------------------------------------------------------------------------
-- Daily at 04:41 UTC. On Supabase pg_cron is available and this creates (or keeps) the job; elsewhere (plain Postgres
-- in tests and CI) it is skipped with a warning. The privacy page says unfinished accounts go after 7 days: it is
-- merged only after one run of this job is seen succeeding (docs/MIGRATIONS.md, "Release 0093").
-- Verify after running: select jobname, schedule, active, command from cron.job where jobname = 'unfinished-accounts-purge';
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('unfinished-accounts-purge', '41 4 * * *', 'select private.unfinished_accounts_purge()');
  else
    raise warning 'pg_cron is not available: unfinished accounts are not deleted. Schedule private.unfinished_accounts_purge() daily (docs/MIGRATIONS.md, "Release 0093").';
  end if;
exception when others then
  raise warning 'could not schedule the purge of unfinished accounts (%): schedule private.unfinished_accounts_purge() daily by hand (docs/MIGRATIONS.md, "Release 0093").', sqlerrm;
end $$;
