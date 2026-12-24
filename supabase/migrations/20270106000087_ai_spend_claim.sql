-- One paid AI call at a time per household, wine and kind of answer: EXPAND, additive only. One private table and three
-- functions for the server's service role. Nothing existing changes, so the server live before this release keeps
-- working unchanged. APPLY THIS BEFORE the server of the same pull request is deployed: that server pays for no
-- profile and no valuation while it cannot take a claim (docs/MIGRATIONS.md, "Release 0087").
--
-- The server reads what is stored, pays for an AI call of up to a minute and more, and writes the answer. Two requests
-- in that window (two tabs, two phones, two members, a retry after a lost answer) both found nothing, both paid and
-- both wrote. The claim of 20261116000039 covers only the profile of a shared catalogue wine; a household's own wine and
-- every valuation had none.
--
-- A claim says "this household is paying for this answer right now". It is taken BEFORE the person's allowance and the
-- money are spent, and given back when the request is done, whatever came of it.
--
-- - Key: household, vintage and kind ('value' or 'profile'). No language: a household keeps ONE profile per vintage and
--   one value history, whatever language they were asked in, so asking in another language is the same purchase. The
--   shared profile, which is kept per language, keeps its own claim (20261116000039), taken after this one.
-- - Holder: taking a claim returns a random token, once, and only that token gives it back. A request that lost its
--   claim (it expired and another took over) or never had one changes nothing. No person is stored.
-- - Expiry: five minutes, set here and not by the caller. The answer says how many seconds it lasts, and the server
--   starts no paid call that could outlive it (server/insights/service.ts). A request that died blocks its wine no longer
--   than that.
-- - Checked here, not only by the server: p_actor (the verified person of the request) is a member of the household now,
--   and the vintage is one that household can see (its own wine, or the shared catalogue).
-- Waiting for a table lock is bounded: a busy table aborts the step cleanly, to be retried.
set local lock_timeout = '5s';

create table private.ai_spend_claims (
  household_id uuid        not null references public.households on delete cascade,
  vintage_id   uuid        not null references public.wine_vintages on delete cascade,
  kind         text        not null check (kind in ('value', 'profile')),
  expires_at   timestamptz not null,
  -- who holds it: known only to the request that took it (returned once, never readable through the API)
  token        uuid        not null,
  primary key (household_id, vintage_id, kind)
);
create index ai_spend_claims_vintage_idx on private.ai_spend_claims (vintage_id);
alter table private.ai_spend_claims enable row level security;
revoke all on private.ai_spend_claims from public, anon, authenticated, service_role;

-- The checks of every question about a claim: a known kind, a member, a vintage of theirs.
create function private.assert_ai_spend(p_actor uuid, p_household_id uuid, p_vintage_id uuid, p_kind text)
  returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_kind is null or p_kind not in ('value', 'profile') then
    raise exception 'unknown kind' using errcode = '22023';
  end if;
  if not exists (select 1 from public.household_members m
                  where m.household_id = p_household_id and m.user_id = p_actor) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  if not exists (select 1 from public.wine_vintages v join public.wines w on w.id = v.wine_id
                  where v.id = p_vintage_id
                    and (w.owner_household_id is null or w.owner_household_id = p_household_id)) then
    raise exception 'not_found' using errcode = 'P0001';
  end if;
end $$;
revoke all on function private.assert_ai_spend(uuid, uuid, uuid, text) from public, anon, authenticated, service_role;

-- {"granted": true,  "token": "<uuid>", "seconds": 300}  yours: spend, then give it back with this token
-- {"granted": false, "token": null,     "seconds": 0}    someone is paying for this answer now: do not spend
-- Atomic (the row lock of the upsert): of any number of simultaneous callers exactly one gets a token. The clock is
-- read after that lock, so a claim that was waited for is judged by the time it is now.
create function public.claim_ai_spend(p_actor uuid, p_household_id uuid, p_vintage_id uuid, p_kind text)
  returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  c_seconds constant int := 300;
  v_got uuid;
begin
  perform private.assert_ai_spend(p_actor, p_household_id, p_vintage_id, p_kind);
  insert into private.ai_spend_claims as c (household_id, vintage_id, kind, expires_at, token)
  values (p_household_id, p_vintage_id, p_kind, clock_timestamp() + make_interval(secs => c_seconds), gen_random_uuid())
  on conflict (household_id, vintage_id, kind) do update
     -- an expired claim changes hands: the old token is void
     set expires_at = clock_timestamp() + make_interval(secs => c_seconds), token = excluded.token
   where c.expires_at <= clock_timestamp()
  returning c.token into v_got;
  -- Claims nobody gave back are kept tidy without a schedule. Rows another call is working on are skipped, so two calls
  -- tidying at the same moment never wait for each other.
  delete from private.ai_spend_claims c
   using (select o.household_id, o.vintage_id, o.kind from private.ai_spend_claims o
           where o.expires_at < clock_timestamp() - interval '1 day'
           limit 50 for update skip locked) old
   where c.household_id = old.household_id and c.vintage_id = old.vintage_id and c.kind = old.kind;
  return jsonb_build_object('granted', v_got is not null, 'token', v_got,
                            'seconds', case when v_got is null then 0 else c_seconds end);
end $$;

-- Whether someone is paying for this answer right now: for a request that did not get the claim and waits for its
-- outcome. It takes nothing and changes nothing.
create function public.ai_spend_running(p_actor uuid, p_household_id uuid, p_vintage_id uuid, p_kind text)
  returns boolean language plpgsql volatile security definer set search_path = '' as $$
begin
  perform private.assert_ai_spend(p_actor, p_household_id, p_vintage_id, p_kind);
  return exists (select 1 from private.ai_spend_claims c
                  where c.household_id = p_household_id and c.vintage_id = p_vintage_id and c.kind = p_kind
                    and c.expires_at > clock_timestamp());
end $$;

-- Gives a claim back: the request that held it is done. Only the token that took the claim gives it back. No membership is
-- asked: someone who left the household during the call must still be able to end what they began. True = given back.
create function public.release_ai_spend(p_household_id uuid, p_vintage_id uuid, p_kind text, p_token uuid)
  returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare n int;
begin
  if p_token is null then return false; end if;
  delete from private.ai_spend_claims c
   where c.household_id = p_household_id and c.vintage_id = p_vintage_id and c.kind = p_kind and c.token = p_token;
  get diagnostics n = row_count;
  return n = 1;
end $$;

revoke all on function public.claim_ai_spend(uuid, uuid, uuid, text),
                       public.ai_spend_running(uuid, uuid, uuid, text),
                       public.release_ai_spend(uuid, uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function public.claim_ai_spend(uuid, uuid, uuid, text),
                          public.ai_spend_running(uuid, uuid, uuid, text),
                          public.release_ai_spend(uuid, uuid, text, uuid)
  to service_role;
