-- Migration 0087: one paid AI call at a time per household, vintage and kind (public.claim_ai_spend,
-- public.ai_spend_running, public.release_ai_spend). Concurrency: scripts/db-ai-spend-claim-concurrency.sh.
begin;

create function test.spend_age(h uuid, v uuid, k text, secs numeric) returns void language sql security definer as $$
  -- as if it had been taken this many seconds ago (a claim lasts 300)
  update private.ai_spend_claims set expires_at = clock_timestamp() + make_interval(secs => 300 - secs)
   where household_id = h and vintage_id = v and kind = k
$$;
create function test.spend_token(h uuid, v uuid, k text) returns uuid language sql security definer as $$
  select token from private.ai_spend_claims where household_id = h and vintage_id = v and kind = k
$$;
create function test.spend_count() returns bigint language sql security definer as $$
  select count(*) from private.ai_spend_claims
$$;
create function test.spend_columns() returns text language sql security definer as $$
  select string_agg(attname, ',' order by attname) from pg_attribute
   where attrelid = 'private.ai_spend_claims'::regclass and attnum > 0 and not attisdropped
$$;
create function test.spend_forbidden(q text) returns boolean language plpgsql as $$
begin
  execute q;
  return false;
exception when insufficient_privilege then return true;
end $$;
grant execute on all functions in schema test to public;

do $$
declare
  h1 uuid; h2 uuid; p uuid; w uuid; v1 uuid; v2 uuid; cv uuid; j jsonb; j2 jsonb; t uuid; claim text; running text; giveback text;
begin
  perform test.mk_users(3);
  perform test.as_user(1); h1 := public.create_household('Home');
  perform test.as_user(3); h2 := public.create_household('Elsewhere');
  perform test.su();
  insert into public.household_members (household_id, user_id, role) values (h1, test.uid(2), 'member');
  -- a wine of household 1 itself, with two vintages; and a catalogue wine
  insert into public.producers (name, country_code, status, owner_household_id, origin)
    values ('Eigen Huis', 'ES', 'provisional', h1, 'user_entered') returning id into p;
  insert into public.wines (producer_id, name, wine_type, country_code, status, owner_household_id, origin)
    values (p, 'Eigen Wijn', 'red', 'ES', 'provisional', h1, 'user_entered') returning id into w;
  insert into public.wine_vintages (wine_id, year) values (w, 2019) returning id into v1;
  insert into public.wine_vintages (wine_id, year) values (w, 2020) returning id into v2;
  insert into public.producers (name, country_code, status, origin) values ('Bodegas Spend', 'ES', 'canonical', 'verified')
    returning id into p;
  insert into public.wines (producer_id, name, wine_type, country_code, status, origin)
    values (p, 'Reserva', 'red', 'ES', 'canonical', 'verified') returning id into w;
  insert into public.wine_vintages (wine_id, year) values (w, 2019) returning id into cv;

  -- ---- who may call -----------------------------------------------------------------------------------------------
  claim := format('select public.claim_ai_spend(%L, %L, %L, ''value'')', test.uid(1), h1, v1);
  running := format('select public.ai_spend_running(%L, %L, %L, ''value'')', test.uid(1), h1, v1);
  giveback := format('select public.release_ai_spend(%L, %L, ''value'', %L)', h1, v1, gen_random_uuid());
  perform test.as_user(1);
  perform test.rec('spend claim: a signed-in person may not call it, not even for their own household',
    test.spend_forbidden(claim) and test.spend_forbidden(running) and test.spend_forbidden(giveback));
  perform test.rec('spend claim: nor its check', test.spend_forbidden(
    format('select private.assert_ai_spend(%L, %L, %L, ''value'')', test.uid(1), h1, v1)));
  perform test.rec('spend claim: nor read, make, change or delete a claim',
    test.spend_forbidden('select 1 from private.ai_spend_claims')
    and test.spend_forbidden(format('insert into private.ai_spend_claims values (%L, %L, ''value'', now(), %L)', h1, v1, gen_random_uuid()))
    and test.spend_forbidden('update private.ai_spend_claims set expires_at = now()')
    and test.spend_forbidden('delete from private.ai_spend_claims'));
  perform test.as_anon();
  perform test.rec('spend claim: nor may a visitor',
    test.spend_forbidden(claim) and test.spend_forbidden(running) and test.spend_forbidden(giveback)
    and test.spend_forbidden('select 1 from private.ai_spend_claims'));
  perform test.as_service();
  perform test.rec('spend claim: the service role reaches the table only through the functions',
    test.spend_forbidden('select 1 from private.ai_spend_claims')
    and test.spend_forbidden('delete from private.ai_spend_claims'));

  -- ---- for whom ---------------------------------------------------------------------------------------------------
  perform test.rec('spend claim: someone of another household is refused',
    test.error_of(format('select public.claim_ai_spend(%L, %L, %L, ''value'')', test.uid(3), h1, v1)) = '42501:not_a_member'
    and test.error_of(format('select public.ai_spend_running(%L, %L, %L, ''value'')', test.uid(3), h1, v1)) = '42501:not_a_member');
  perform test.rec('spend claim: so is a person who does not exist, and nobody at all',
    test.error_of(format('select public.claim_ai_spend(%L, %L, %L, ''value'')', gen_random_uuid(), h1, v1)) = '42501:not_a_member'
    and test.error_of(format('select public.claim_ai_spend(null, %L, %L, ''value'')', h1, v1)) = '42501:not_a_member');
  perform test.rec('spend claim: another household''s own wine is not found, also not by a member of the asking household',
    test.error_of(format('select public.claim_ai_spend(%L, %L, %L, ''value'')', test.uid(3), h2, v1)) = 'P0001:not_found');
  perform test.rec('spend claim: nor is a vintage that does not exist',
    test.error_of(format('select public.claim_ai_spend(%L, %L, %L, ''value'')', test.uid(1), h1, gen_random_uuid())) = 'P0001:not_found');
  perform test.rec('spend claim: an unknown kind is refused, and so is none',
    test.error_of(format('select public.claim_ai_spend(%L, %L, %L, ''photo'')', test.uid(1), h1, v1)) like '22023:%'
    and test.error_of(format('select public.claim_ai_spend(%L, %L, %L, null)', test.uid(1), h1, v1)) like '22023:%');
  perform test.rec('spend claim: no refusal left anything behind', test.spend_count() = 0);

  -- ---- one holder ---------------------------------------------------------------------------------------------------
  perform test.rec('spend claim: nobody is paying yet', not public.ai_spend_running(test.uid(1), h1, v1, 'value'));
  j := public.claim_ai_spend(test.uid(1), h1, v1, 'value');
  perform test.rec('spend claim: the first request gets it, with its token and five minutes',
    (j->>'granted')::boolean and (j->>'token')::uuid = test.spend_token(h1, v1, 'value') and (j->>'seconds')::int = 300);
  j2 := public.claim_ai_spend(test.uid(1), h1, v1, 'value');
  perform test.rec('spend claim: the same person again does not, and hears no token',
    not (j2->>'granted')::boolean and j2->'token' = 'null'::jsonb and (j2->>'seconds')::int = 0);
  j2 := public.claim_ai_spend(test.uid(2), h1, v1, 'value');
  perform test.rec('spend claim: nor does another member of the household', not (j2->>'granted')::boolean);
  perform test.rec('spend claim: every member can be told that it is running', public.ai_spend_running(test.uid(2), h1, v1, 'value'));
  perform test.rec('spend claim: the other kind, another vintage and another household are purchases of their own',
    (public.claim_ai_spend(test.uid(2), h1, v1, 'profile')->>'granted')::boolean
    and (public.claim_ai_spend(test.uid(1), h1, v2, 'value')->>'granted')::boolean
    and (public.claim_ai_spend(test.uid(1), h1, cv, 'value')->>'granted')::boolean
    and (public.claim_ai_spend(test.uid(3), h2, cv, 'value')->>'granted')::boolean);
  perform test.rec('spend claim: a claim names no person',
    test.spend_count() = 5 and test.spend_columns() = 'expires_at,household_id,kind,token,vintage_id');

  -- ---- giving it back -------------------------------------------------------------------------------------------------
  t := (j->>'token')::uuid;
  perform test.rec('spend release: a wrong token, no token or another claim''s token gives nothing back',
    not public.release_ai_spend(h1, v1, 'value', gen_random_uuid())
    and not public.release_ai_spend(h1, v1, 'value', null)
    and not public.release_ai_spend(h1, v1, 'value', test.spend_token(h1, v1, 'profile'))
    and not public.release_ai_spend(h1, v1, 'value', test.spend_token(h1, v2, 'value')));
  perform test.rec('spend release: nor does the right token for another kind, vintage or household',
    not public.release_ai_spend(h1, v1, 'profile', t) and not public.release_ai_spend(h1, v2, 'value', t)
    and not public.release_ai_spend(h2, v1, 'value', t) and test.spend_count() = 5
    and public.ai_spend_running(test.uid(1), h1, v1, 'value'));
  perform test.rec('spend release: its holder gives it back, once',
    public.release_ai_spend(h1, v1, 'value', t) and not public.release_ai_spend(h1, v1, 'value', t)
    and test.spend_count() = 4 and not public.ai_spend_running(test.uid(1), h1, v1, 'value'));
  j := public.claim_ai_spend(test.uid(2), h1, v1, 'value');
  perform test.rec('spend claim: and the next request gets it, with another token',
    (j->>'granted')::boolean and (j->>'token')::uuid <> t);

  -- ---- it expires by itself ----------------------------------------------------------------------------------------------
  perform test.spend_age(h1, v1, 'value', 295);
  perform test.rec('spend expiry: still held just inside its time',
    not (public.claim_ai_spend(test.uid(1), h1, v1, 'value')->>'granted')::boolean
    and public.ai_spend_running(test.uid(1), h1, v1, 'value'));
  perform test.spend_age(h1, v1, 'value', 301);
  perform test.rec('spend expiry: past it, nobody is paying any more', not public.ai_spend_running(test.uid(1), h1, v1, 'value'));
  j2 := public.claim_ai_spend(test.uid(1), h1, v1, 'value');
  perform test.rec('spend expiry: the next request takes it over with a new token',
    (j2->>'granted')::boolean and j2->>'token' <> j->>'token' and (j2->>'token')::uuid = test.spend_token(h1, v1, 'value'));
  perform test.rec('spend expiry: for a full new time', public.ai_spend_running(test.uid(1), h1, v1, 'value')
    and not (public.claim_ai_spend(test.uid(2), h1, v1, 'value')->>'granted')::boolean);
  perform test.rec('spend expiry: the old holder''s late release does not give back the new holder''s claim',
    not public.release_ai_spend(h1, v1, 'value', (j->>'token')::uuid) and public.ai_spend_running(test.uid(1), h1, v1, 'value'));

  -- ---- leaving the household during the call --------------------------------------------------------------------------------
  perform test.su();
  delete from public.household_members where household_id = h1 and user_id = test.uid(2);
  perform test.as_service();
  perform test.rec('spend claim: someone who left the household is refused from then on',
    test.error_of(format('select public.claim_ai_spend(%L, %L, %L, ''value'')', test.uid(2), h1, v2)) = '42501:not_a_member');
  perform test.rec('spend release: but the claim they held can still be given back',
    public.release_ai_spend(h1, v1, 'profile', test.spend_token(h1, v1, 'profile')));

  -- ---- nothing piles up ------------------------------------------------------------------------------------------------------
  perform test.spend_age(h1, v2, 'value', 90000);
  perform public.claim_ai_spend(test.uid(1), h1, v1, 'profile');
  perform test.rec('spend claim: one that expired more than a day ago is removed by the next claim',
    test.spend_token(h1, v2, 'value') is null and test.spend_count() = 4);
  perform test.su();
  delete from public.wine_vintages where id = v1;
  perform test.rec('spend claim: a deleted vintage takes its claims with it', test.spend_count() = 2);
  delete from public.households where id = h2;
  perform test.rec('spend claim: so does a deleted household', test.spend_count() = 1);
  perform test.rec('spend claim: no claim ever wrote a profile or a value',
    test.count_of('select 1 from public.vintage_insights') = 0 and test.count_of('select 1 from public.vintage_valuations') = 0);
end $$;
rollback;
