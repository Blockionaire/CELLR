#!/usr/bin/env bash
# Step 7 · replay-suite (last: it leaves its synthetic people in the project). The repository's own privacy-replay test
# (scripts/db-restore-privacy-replay.sh, REPLAY_TEST_MODE=supabase), unchanged, against the hosted project: the same
# test CI runs on a local Supabase stack, now with the hosted roles, Storage guard and pooler. It creates (and drops)
# a database `replay_old` on the same server, so the connected role needs CREATEDB; without it the step is SKIP.
set -euo pipefail
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"
hv_guard

if [ "$(hdb -c "select rolcreatedb from pg_roles where rolname = current_user")" != t ]; then
  record replay-suite "privacy replay test (db-restore-privacy-replay.sh)" SKIP "the role cannot create the database replay_old"
  exit 0
fi
if [ "$(hdb -c "select exists (select 1 from auth.users u
      where u.id = 'aaaaaaaa-0000-0000-0000-000000000001'::uuid)")" = t ]; then
  record replay-suite "privacy replay test (db-restore-privacy-replay.sh)" SKIP "its synthetic people are already there (an earlier run): it needs a fresh project"
  exit 0
fi

t="$(now_ms)"
out="$(REPLAY_TEST_MODE=supabase DATABASE_URL="$HV_DB_URL" bash "$HV_ROOT/scripts/db-restore-privacy-replay.sh" 2>&1)" && rc=0 || rc=$?
printf '%s\n' "$out" | sed 's/^/    /'
passed="$(grep -c '^•' <<<"$out" || true)"
failed="$(grep -c '^✗' <<<"$out" || true)"
check replay-suite "privacy replay test (db-restore-privacy-replay.sh), on hosted" "$(ok [ "$rc" = 0 ] && [ "$failed" = 0 ])" \
  "exit $rc, $passed passed, $failed failed, $((($(now_ms) - t) / 1000)) s"
