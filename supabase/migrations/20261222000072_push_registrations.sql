-- Only the server registers devices. Keep a person's own read and unsubscribe paths.
revoke insert, update on public.push_subscriptions from public, anon, authenticated;
drop policy push_subscriptions_insert on public.push_subscriptions;

-- Keep in sync with server/push/endpoint.ts. Match the complete HTTPS authority.
create function private.push_provider_allowed(endpoint text)
  returns boolean language sql immutable strict set search_path = '' as $$
  select endpoint collate "C" ~
    '^https://(fcm\.googleapis\.com/fcm/send/|updates\.push\.services\.mozilla\.com/wpush/v[12]/|web\.push\.apple\.com/|[a-z0-9-]+\.notify\.windows\.com/w/)[A-Za-z0-9_./~?=+%:&-]+$'
$$;
revoke all on function private.push_provider_allowed(text) from public, anon, authenticated;
grant execute on function private.push_provider_allowed(text) to service_role;

-- Preserve existing registrations for unsubscribe and account deletion. Only the
-- ten newest supported endpoints per account participate in delivery.
alter table public.push_subscriptions add column active boolean not null default true;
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

-- Both the INSERT and UPDATE halves of a registration upsert may run. A
-- re-registration of the same device uses its existing place in the allowance.
create function private.limit_push_devices() returns trigger
  language plpgsql security definer set search_path = '' as $$
begin
  if not new.active then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('push:' || new.user_id::text, 0));
  if (select count(*) from public.push_subscriptions s
       where s.user_id = new.user_id and s.active and s.endpoint <> new.endpoint) >= 10 then
    raise exception 'push_device_limit' using errcode = '54000';
  end if;
  return new;
end $$;
revoke all on function private.limit_push_devices() from public, anon, authenticated, service_role;
create trigger push_device_limit before insert or update of user_id, endpoint, active on public.push_subscriptions
  for each row execute function private.limit_push_devices();
