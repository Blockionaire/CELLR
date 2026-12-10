#!/usr/bin/env bash
# Step 2 · migrate. supabase/migrations/* applied in order the way the repository applies migrations to a hosted
# project (route A, docs/MIGRATIONS.md §2 and §6: the Supabase CLI's `db push`, dry run first), which records every
# version in supabase_migrations.schema_migrations; then the history must be exactly the repository's files.
# Then the permission suite (supabase/tests, scripts/db-test.sh DB_TEST_MODE=supabase) against the hosted database,
# as `postgres` (not a superuser there). A failing test is reported with its name; nothing is weakened or skipped.
set -euo pipefail
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"
hv_guard
cd "$HV_ROOT"
SUPABASE="$HV_ROOT/node_modules/.bin/supabase"

files="$(find supabase/migrations -maxdepth 1 -name '*.sql' | wc -l)"
before="$(hv_history_count)"

t0="$(now_ms)"
dry="$("$SUPABASE" db push --db-url "$HV_DB_URL" --dry-run --include-seed --skip-vault --yes 2>&1)" \
  || { echo "$dry" | tail -20; die "the dry run failed"; }
pending="$(grep -cE '^ *• *[0-9]{14}_' <<<"$dry" || true)"
check migrate "dry run lists exactly the migrations not yet recorded" "$(ok [ "$pending" -eq $((files - before)) ])" \
  "files $files, recorded $before, listed $pending"

out="$("$SUPABASE" db push --db-url "$HV_DB_URL" --include-seed --skip-vault --yes 2>&1)" \
  || { echo "$out" | grep -vE '^\s*$' | tail -25; die "db push failed"; }
grep -iE '^(warning|notice)' <<<"$out" | sort | uniq -c | sed 's/^/  /' | head -20 || true
record migrate "db push (route A)" PASS "$pending applied, $((($(now_ms) - t0) / 1000)) s"

repo="$(find supabase/migrations -maxdepth 1 -name '*.sql' -printf '%f\n' | sed -E 's/^([0-9]{14})_.*/\1/' | sort | tr '\n' ' ')"
remote="$(hdb -c "select string_agg(version, ' ' order by version) || ' ' from supabase_migrations.schema_migrations")"
check migrate "supabase_migrations.schema_migrations = the repository's files" "$(ok [ "$repo" = "$remote" ])" \
  "$(wc -w <<<"$remote") versions"
check migrate "0066 shared_racks recorded" "$(ok [ "$(hdb -c "select count(*) from supabase_migrations.schema_migrations
  where version = '20261216000066' and name = 'shared_racks'")" = 1 ])"
again="$("$SUPABASE" db push --db-url "$HV_DB_URL" --dry-run --skip-vault --yes 2>&1 || true)"
check migrate "a second dry run has nothing to push" "$(ok [ "$(grep -cE '^ *• *[0-9]{14}_' <<<"$again" || true)" = 0 ])"

# ---- the permission suite against the hosted database ---------------------------------------------------------------
t0="$(now_ms)"
suite="$(DB_TEST_MODE=supabase DATABASE_URL="$HV_DB_URL" bash scripts/db-test.sh 2>&1)" && rc=0 || rc=$?
summary="$(grep -E '^• [0-9]+ passed' <<<"$suite" | tail -1)"
grep -E 'NOTICE:  FAIL|ERROR|HINT' <<<"$suite" | sed 's/^/  /' | head -60 || true
check suite "permission suite (supabase/tests) on the hosted database" "$(ok [ "$rc" = 0 ])" \
  "${summary#• }, $((($(now_ms) - t0) / 1000)) s"
# Tests that need what a hosted project's postgres does not have (a superuser, another database) are named above.
needs_su="$(grep -ciE 'must be (a )?superuser|permission denied to (create|set|alter)|must be owner' <<<"$suite" || true)"
if [ "$needs_su" = 0 ]; then
  record suite "no test needs a privilege the hosted postgres lacks" PASS
else
  record suite "tests that need a privilege the hosted postgres lacks" FAIL "$needs_su error line(s), named above"
fi
