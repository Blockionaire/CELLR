#!/usr/bin/env bash
# Step 1 · guard. Before anything touches the database: the target must be the throwaway project.
#   1. The API URL's project ref and the database URL's project ref are hashed (sha256); neither may be one of the
#      protected projects (lib.sh HV_DENIED_REF_SHA256), and they must be the same project.
#   2. public.__validation_tmp_marker: if it exists, this is the throwaway project of an earlier run. If it does not,
#      it is created ONLY on a fresh, empty project (no public.bottles, no migration history): app tables without the
#      marker mean someone else's database, and the run stops.
# Prints PASS/FAIL only. Exits non-zero on any refusal, so no later step runs.
set -euo pipefail
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"

hv_check_target
record guard "target is not a protected project; database and API are the same project" PASS
hdb -c "select 1" >/dev/null || die "the database cannot be reached"

marker="$(hdb -c "select to_regclass('public.__validation_tmp_marker') is not null")"
bottles="$(hdb -c "select to_regclass('public.bottles') is not null")"
history="$(hv_history_count)"
if [ "$marker" = t ]; then
  record guard "marker table present (the throwaway project of an earlier run)" PASS
elif [ "$bottles" = t ] || [ "$history" != 0 ]; then
  record guard "app tables or a migration history WITHOUT the marker: not a fresh throwaway project" FAIL
  die "refused: this database already holds an application and no throwaway marker"
else
  hdb >/dev/null <<'SQL'
begin;
-- The throwaway marker: proves to every later run that this is the validation project. RLS on and no policy (the API
-- roles see nothing); the service role keeps the access every public table has (00_hygiene expects it).
create table public.__validation_tmp_marker (
  id int primary key default 1 check (id = 1),
  created_at timestamptz not null default now(),
  purpose text not null default 'CELLR hosted validation: synthetic data only; delete this project afterwards',
  pilot_user_ids uuid[]
);
alter table public.__validation_tmp_marker enable row level security;
revoke all on public.__validation_tmp_marker from public, anon, authenticated;
grant select, insert, update, delete on public.__validation_tmp_marker to service_role;
insert into public.__validation_tmp_marker default values;
commit;
SQL
  record guard "fresh empty project: marker table created" PASS
fi
hv_check_marker
record guard "marker table present after setup" PASS
