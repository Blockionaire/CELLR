-- Direct-client hardening, step (c): CLOSE push registrations. Apply only after the app that registers devices with
-- the service role (0070) is deployed (docs/MIGRATIONS.md, "0070-0075"). A person keeps reading and removing their
-- own registrations.
revoke insert, update on public.push_subscriptions from public, anon, authenticated;
drop policy push_subscriptions_insert on public.push_subscriptions;

-- Existing registrations are kept, so unsubscribe and account deletion still find them. Only the ten newest
-- supported endpoints of each account stay active for delivery; the others are marked inactive, never deleted.
with ranked as (
  select id, private.push_provider_allowed(endpoint) as supported,
         row_number() over (partition by user_id order by private.push_provider_allowed(endpoint) desc,
                            created_at desc, id desc) as position
    from public.push_subscriptions
)
update public.push_subscriptions s set active = false from ranked r
 where s.id = r.id and (not r.supported or r.position > 10);

alter table public.push_subscriptions add constraint push_active_provider
  check (not active or private.push_provider_allowed(endpoint));

-- At most ten active devices per account. Both halves of a registration upsert may run; a device registering again
-- keeps its own place in the allowance. The error is final, not something to retry (the app says so).
create function private.limit_push_devices() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if not new.active then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('push:' || new.user_id::text, 0));
  if (select count(*) from public.push_subscriptions s
       where s.user_id = new.user_id and s.active and s.endpoint <> new.endpoint) >= 10 then
    raise exception 'push_device_limit' using errcode = '23514';
  end if;
  return new;
end $$;
revoke all on function private.limit_push_devices() from public, anon, authenticated, service_role;
create trigger push_device_limit before insert or update of user_id, endpoint, active on public.push_subscriptions
  for each row execute function private.limit_push_devices();
