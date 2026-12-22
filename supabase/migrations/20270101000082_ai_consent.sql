-- WP3 (docs/mobile/NATIVE-APP-PLAN.md §3 and §4): a person's consent to send label photos to the AI provider (which
-- reads their text), stored per person and withdrawable. EXPAND only: one new table, nothing existing changes. Safe to apply
-- before the app that uses it is deployed (docs/MIGRATIONS.md §2d): the live app never touches the table, and the
-- new app reads a missing table as "no consent recorded" and refuses to record one until the table exists.
--
-- One row per person, theirs alone:
-- - The person reads their own row. Nobody else does, not even someone in the same household: it is not a column of
--   public.profiles, which household members can read.
-- - Only the server writes it (service role), for the verified person and with the version of the consent text the
--   person was shown. A session cannot record a consent, a version or a moment of its own making, for itself or for
--   anyone else, and cannot remove the record.
-- - Withdrawing keeps the row with withdrawn_at set, so "withdrew" stays distinct from "never asked"; consenting again
--   starts it over. The row goes with the account (on delete cascade).
-- Nothing here repairs data, and creating the table waits at most 5 seconds for the lock on auth.users that its
-- foreign key needs: a busy moment aborts the step cleanly, to be retried.
set local lock_timeout = '5s';

create table public.ai_consents (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  -- the consent text the person agreed to (AI_CONSENT_VERSION in packages/domain/src/ai-consent.ts)
  text_version text not null check (text_version ~ '^[a-z0-9][a-z0-9.-]{0,31}$'),
  given_at     timestamptz not null default now(),
  withdrawn_at timestamptz,
  constraint ai_consents_withdrawn_after_given check (withdrawn_at is null or withdrawn_at >= given_at)
);

alter table public.ai_consents enable row level security;

revoke all on public.ai_consents from public, anon, authenticated;
grant select on public.ai_consents to authenticated;
grant select, insert, update, delete on public.ai_consents to service_role;

create policy ai_consents_select_own on public.ai_consents for select to authenticated
  using (user_id = (select auth.uid()));
-- (no insert, update or delete policy and no such grant: only the server records a consent or its withdrawal)
