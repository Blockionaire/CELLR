#!/usr/bin/env bash
# Step 3 · privileges. Is the hosted project what the local tests assumed? Booleans and counts only:
#   - the role the replay and the restore run as (current_user, rolsuper, rolbypassrls, rolcreatedb);
#   - CELLR's triggers on auth.users and Storage's own on storage.objects;
#   - storage.allow_delete_query: without it a stored file's row cannot be deleted by SQL, with it (for one transaction)
#     it can, as the replay does (synthetic row, rolled back);
#   - session_replication_role settable (the restore loads data with triggers off);
#   - pg_cron, and the shared-racks-retention job hourly at '29 * * * *', active;
#   - set role: authenticated, anon and service_role can be taken and left (reset role, set role postgres); the
#     platform's own superuser cannot;
#   - the Shared Racks functions' grants, as 0066 and supabase/tests/00_hygiene.test.sql expect them.
set -euo pipefail
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"
hv_guard

IFS='|' read -r who su bypass createdb <<<"$(hdb -c "select current_user, rolsuper, rolbypassrls, rolcreatedb
  from pg_roles where rolname = current_user")"
record privileges "connected role" INFO "role=$who rolsuper=$su rolbypassrls=$bypass rolcreatedb=$createdb"
check privileges "not a superuser (as the replay expects on a hosted project)" "$(ok [ "$su" = f ])"
check privileges "BYPASSRLS (pg_dump of every row, the restore's data load)" "$(ok [ "$bypass" = t ])"

IFS='|' read -r n_auth created allow n_storage protect <<<"$(hdb -c "select
  (select count(*) from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal),
  exists (select 1 from pg_trigger where tgrelid = 'auth.users'::regclass and tgname = 'on_auth_user_created'),
  exists (select 1 from pg_trigger where tgrelid = 'auth.users'::regclass and tgname = 'a_enforce_signup_allowlist'),
  (select count(*) from pg_trigger where tgrelid = 'storage.objects'::regclass and not tgisinternal),
  exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
           where t.tgrelid = 'storage.objects'::regclass and p.proname = 'protect_delete')")"
check privileges "CELLR's triggers on auth.users (profile, sign-up allowlist)" "$(ok [ "$created$allow" = tt ])" \
  "$n_auth trigger(s) on auth.users"
check privileges "Storage's delete guard on storage.objects (storage.protect_delete)" "$(ok [ "$protect" = t ])" \
  "$n_storage trigger(s) on storage.objects"

# The replay's way of deleting a stored file's row, and that it is refused without it (synthetic row, rolled back).
out="$(hdb 2>&1 <<'SQL' || true
begin;
insert into storage.objects (bucket_id, name) values ('bottle-images', '__hv_probe/probe.jpg');
savepoint s;
do $$ begin
  begin
    delete from storage.objects where bucket_id = 'bottle-images' and name = '__hv_probe/probe.jpg';
    raise notice 'GUARD=open';
  exception when others then raise notice 'GUARD=closed';
  end;
end $$;
rollback to savepoint s;
set local storage.allow_delete_query = 'true';
with d as (delete from storage.objects where bucket_id = 'bottle-images' and name = '__hv_probe/probe.jpg' returning 1)
select 'ALLOWED=' || count(*) from d;
rollback;
SQL
)"
check privileges "deleting a stored file's row by SQL is refused without storage.allow_delete_query" "$(ok grep -q 'GUARD=closed' <<<"$out")"
check privileges "storage.allow_delete_query lets the replay's role delete it" "$(ok grep -qx 'ALLOWED=1' <<<"$out")"

check privileges "session_replication_role = replica can be set (the restore's data load)" \
  "$(ok [ "$(hdb -c "begin; set local session_replication_role = replica; select current_setting('session_replication_role'); rollback;" 2>/dev/null | head -1)" = replica ])"

IFS='|' read -r cron schedule active jobs <<<"$(hdb -c "select
  exists (select 1 from pg_extension where extname = 'pg_cron'),
  coalesce((select schedule from cron.job where jobname = 'shared-racks-retention'), '-'),
  coalesce((select active from cron.job where jobname = 'shared-racks-retention'), false),
  (select count(*) from cron.job)" 2>/dev/null || echo "f|-|f|0")"
check privileges "pg_cron installed" "$(ok [ "$cron" = t ])" "$jobs job(s) scheduled"
check privileges "shared-racks-retention scheduled '29 * * * *', active" "$(ok [ "$schedule|$active" = "29 * * * *|t" ])" \
  "schedule '$schedule', active=$active"

roles="$(hdb 2>/dev/null <<'SQL' || true
begin;
set local role authenticated; select 'authenticated=' || (current_user = 'authenticated');
reset role;
set local role anon; select 'anon=' || (current_user = 'anon');
reset role;
set local role service_role; select 'service_role=' || (current_user = 'service_role');
set role postgres; select 'back=' || (current_user = 'postgres');
rollback;
SQL
)"
check privileges "set role authenticated / anon / service_role, and reset role (the suite's test.as_*, test.su)" \
  "$(ok [ "$(grep -cE '^(authenticated|anon|service_role)=true$' <<<"$roles")" = 3 ])"
check privileges "set role postgres from service_role returns to the database owner" "$(ok grep -qx 'back=true' <<<"$roles")"
check privileges "set role to the platform's superuser is refused" \
  "$(ok [ "$(hdb -c "begin; set local role supabase_admin; select 1; rollback;" 2>/dev/null | head -1)" != 1 ])"

# The Shared Racks functions' grants: people's functions to authenticated only, the admin portal's to service_role
# only, private ones to no API role, and nothing at all to anon (00_hygiene: anon executes nothing in public/private).
bad="$(hdb <<'SQL'
with f as (
  select p.oid, n.nspname, p.proname,
         case when n.nspname = 'private' then 'none'
              when p.proname like 'admin\_shared\_rack%' then 'service'
              else 'people' end as kind
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where (n.nspname = 'public' and (p.proname like 'shared\_rack%' or p.proname like 'my\_shared\_rack%'
                                    or p.proname like 'admin\_shared\_rack%'))
      or (n.nspname = 'private' and p.proname like 'shared\_rack%'
          and p.prorettype <> 'trigger'::regtype))
select count(*) filter (where kind = 'people') || ' ' || count(*) filter (where kind = 'service') || ' '
       || count(*) filter (where kind = 'none') || ' '
       || count(*) filter (where has_function_privilege('anon', oid, 'execute')
                            or (kind = 'people') <> has_function_privilege('authenticated', oid, 'execute')
                            or (kind = 'service') <> has_function_privilege('service_role', oid, 'execute'))
  from f;
SQL
)"
read -r people service none wrong <<<"$bad"
check privileges "Shared Racks grants as 0066 sets them (people: authenticated; admin: service_role; private: none; anon: nothing)" \
  "$(ok [ "$wrong" = 0 ])" "$people people, $service admin, $none private functions; $wrong wrong"
check privileges "anon executes no function in public/private (00_hygiene)" \
  "$(ok [ "$(hdb -c "select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private') and has_function_privilege('anon', p.oid, 'execute')")" = 0 ])"
