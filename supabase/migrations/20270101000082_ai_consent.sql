-- WP3 (docs/mobile/NATIVE-APP-PLAN.md §3 and §4): a person's consent to send data to the AI provider, per purpose,
-- stored per person and withdrawable. EXPAND only: two new tables and two functions, nothing existing changes. Safe to
-- apply before the code that uses it is deployed (docs/MIGRATIONS.md §2d): the live app never touches either, and
-- the new code reads a missing table as "no consent recorded" and refuses to record one until the table exists.
--
-- One row per person and purpose (packages/domain/src/ai-consent.ts: 'wine' for wine recognition and wine
-- information, 'sommelier' for the Sommelier), theirs alone:
-- - The person reads their own rows. Nobody else does, not even someone in the same household: it is not a column
--   of public.profiles, which household members can read.
-- - Only the server writes them (service role), through public.set_ai_consent below, for the verified person and with
--   the version of the consent text the person was shown. A session cannot record a consent, a version or a moment of
--   its own making, for itself or for anyone else, and cannot remove the record.
-- - Every write moves `revision` on. A consent names the revision the person saw (0: no row yet) and is kept only
--   while that is still the revision, so a consent that arrives late or twice cannot undo a withdrawal made since.
--   A withdrawal always wins: it needs no revision, and it moves the revision on even when nothing was given yet
--   (it then creates the row), which voids any consent still on its way.
-- - A consent also names the GENERATION it was read in (public.ai_consent_generation, one random value for the whole
--   database). Restoring a backup brings back old revisions, and "no row yet" again, so a consent read before the
--   restore could match once more; the restore procedure (docs/BACKUP-RECOVERY.md §7.6) therefore calls
--   public.ai_consent_after_restore() before traffic resumes, which replaces the generation (every consent read
--   before it is refused, whatever revision it names) and withdraws every consent the backup brought back.
-- - Withdrawing keeps the row, with the version and moment of the consent it ends, so "withdrew" stays distinct from
--   "never asked"; consenting again starts it over. A withdrawal of a withdrawn row keeps its first moment. The rows
--   go with the account (on delete cascade).
-- - Moments come from the database at the moment of the write (clock_timestamp(), not the transaction's start), never
--   from a request. A withdrawal is never dated before the consent it ends: a consent committed by another transaction
--   that began later is seen when the withdrawal takes the row's lock, and the withdrawal is dated no earlier than it,
--   so a withdrawal never fails on the order of two writes.
-- Nothing here repairs data, and creating the table waits at most 5 seconds for the lock on auth.users that its
-- foreign key needs: a busy moment aborts the step cleanly, to be retried.
set local lock_timeout = '5s';

create table public.ai_consents (
  user_id      uuid not null references auth.users (id) on delete cascade,
  purpose      text not null check (purpose in ('wine', 'sommelier')),
  -- the consent text the person agreed to (AI_CONSENT_VERSIONS in packages/domain/src/ai-consent.ts); null when
  -- they withdrew before ever agreeing
  text_version text check (text_version ~ '^[a-z0-9][a-z0-9.-]{0,31}$'),
  given_at     timestamptz,
  withdrawn_at timestamptz,
  revision     bigint not null default 1 check (revision > 0),
  updated_at   timestamptz not null default clock_timestamp(),
  primary key (user_id, purpose),
  constraint ai_consents_given_whole check ((text_version is null) = (given_at is null)),
  constraint ai_consents_given_or_withdrawn check (given_at is not null or withdrawn_at is not null),
  constraint ai_consents_withdrawn_after_given
    check (withdrawn_at is null or given_at is null or withdrawn_at >= given_at)
);

alter table public.ai_consents enable row level security;

revoke all on public.ai_consents from public, anon, authenticated;
grant select on public.ai_consents to authenticated;
grant select, insert, update, delete on public.ai_consents to service_role;

create policy ai_consents_select_own on public.ai_consents for select to authenticated
  using (user_id = (select auth.uid()));
-- (no insert, update or delete policy and no such grant: only the server records a consent or its withdrawal)

-- The generation every consent is read in (see above): exactly one row, readable by every signed-in person (it says
-- nothing about anyone), changed only by public.ai_consent_after_restore().
create table public.ai_consent_generation (
  singleton  boolean primary key default true check (singleton),
  generation uuid not null default gen_random_uuid(),
  changed_at timestamptz not null default clock_timestamp()
);
insert into public.ai_consent_generation default values;

alter table public.ai_consent_generation enable row level security;

revoke all on public.ai_consent_generation from public, anon, authenticated;
grant select on public.ai_consent_generation to authenticated;
grant select on public.ai_consent_generation to service_role;

create policy ai_consent_generation_select on public.ai_consent_generation for select to authenticated
  using (true);

-- The one way the server writes a consent. p_version null withdraws (p_expected_revision and p_generation are then
-- ignored); otherwise it gives consent to that text version, only when the row is still at p_expected_revision (0: no
-- row yet) and p_generation is still the database's generation. Answers whether it was kept and the revision the row
-- is at now (0: still no row).
create function public.set_ai_consent(p_user_id uuid, p_purpose text, p_version text, p_expected_revision bigint,
                                      p_generation uuid)
  returns table (applied boolean, revision bigint)
  language plpgsql volatile security invoker set search_path = '' as $$
declare
  r bigint;
begin
  if p_user_id is null or p_purpose is null then
    raise exception 'a person and a purpose are needed' using errcode = '22023';
  end if;

  if p_version is null then
    -- the moment is taken when the row is written, after its lock: never before a consent another transaction
    -- committed meanwhile, and the first withdrawal's moment is kept
    insert into public.ai_consents as c (user_id, purpose, withdrawn_at, updated_at)
      values (p_user_id, p_purpose, clock_timestamp(), clock_timestamp())
    on conflict (user_id, purpose) do update
      set withdrawn_at = coalesce(c.withdrawn_at, greatest(clock_timestamp(), c.given_at)),
          revision = c.revision + 1,
          updated_at = greatest(clock_timestamp(), c.updated_at)
    returning c.revision into r;
    return query select true, r;
    return;
  end if;

  if p_expected_revision is null or p_expected_revision < 0 or p_generation is null then
    raise exception 'a consent names the revision and the generation the person saw' using errcode = '22023';
  end if;

  -- read in another generation (before a restore): never kept, whatever its revision
  if not exists (select 1 from public.ai_consent_generation g where g.generation = p_generation) then
    select c.revision into r from public.ai_consents as c where c.user_id = p_user_id and c.purpose = p_purpose;
    return query select false, coalesce(r, 0::bigint);
    return;
  end if;

  if p_expected_revision = 0 then
    insert into public.ai_consents as c (user_id, purpose, text_version, given_at, updated_at)
      values (p_user_id, p_purpose, p_version, clock_timestamp(), clock_timestamp())
    on conflict (user_id, purpose) do nothing
    returning c.revision into r;
  else
    update public.ai_consents as c
       set text_version = p_version,
           given_at = greatest(clock_timestamp(), c.withdrawn_at, c.given_at),
           withdrawn_at = null,
           revision = c.revision + 1,
           updated_at = greatest(clock_timestamp(), c.updated_at)
     where c.user_id = p_user_id and c.purpose = p_purpose and c.revision = p_expected_revision
    returning c.revision into r;
  end if;

  if r is not null then
    return query select true, r;
    return;
  end if;
  select c.revision into r from public.ai_consents as c where c.user_id = p_user_id and c.purpose = p_purpose;
  return query select false, coalesce(r, 0::bigint);
end $$;

revoke all on function public.set_ai_consent(uuid, text, text, bigint, uuid) from public, anon, authenticated;
grant execute on function public.set_ai_consent(uuid, text, text, bigint, uuid) to service_role;

-- After restoring a backup, before the app takes traffic again (docs/BACKUP-RECOVERY.md §7.6): a new generation, so
-- that no consent read before the restore can be kept, and every consent the backup brought back withdrawn, since it
-- may have been withdrawn after the backup was taken. Everyone is asked again. Run by the operator as the database
-- owner; no role of the app may call it. Answers how many consents it withdrew and the new generation.
create function public.ai_consent_after_restore()
  returns table (withdrawn bigint, generation uuid)
  language plpgsql volatile security invoker set search_path = '' as $$
declare
  n bigint;
  g uuid;
begin
  update public.ai_consent_generation as x
     set generation = gen_random_uuid(), changed_at = clock_timestamp()
   where x.singleton
  returning x.generation into g;
  if g is null then
    raise exception 'the consent generation is missing' using errcode = 'P0002';
  end if;
  with ended as (
    update public.ai_consents as c
       set withdrawn_at = greatest(clock_timestamp(), c.given_at),
           revision = c.revision + 1,
           updated_at = greatest(clock_timestamp(), c.updated_at)
     where c.withdrawn_at is null
    returning 1
  )
  select count(*) into n from ended;
  return query select n, g;
end $$;

revoke all on function public.ai_consent_after_restore() from public, anon, authenticated, service_role;
