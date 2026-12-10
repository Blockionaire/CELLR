#!/usr/bin/env bash
# Shared racks (migration 0066): every constraint of its tables must read the same after a dump and a restore.
#
# The backup rehearsal (scripts/db-backup/rehearse-restore.sh, CI job "backup-recovery") compares the schema of a
# restored database with its source, constraint definitions included. Postgres stores a CHECK as a parsed tree and
# prints it back as text; some ways of writing a condition are stored in one shape and come back from that text in
# another (`x between 1 and 60 and y` is stored as "(a AND b) AND c", and its printed form is read back as
# "a AND b AND c"). Such a constraint is correct, but differs after a restore, and the rehearsal fails.
# This does the same round trip without Docker: the schema is dumped with pg_dump, restored into a second database of
# the same throwaway cluster, and the definition of EVERY constraint and index of the shared-rack tables is compared.
# And the rollback written in the header of 0066 runs as it stands and leaves the schema exactly as before 0066.
#   bash scripts/db-shared-racks-roundtrip.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/temp-cluster.sh
source "$ROOT/scripts/lib/temp-cluster.sh"
OUT="$(mktemp -d)"
[ "$(id -u)" = 0 ] && chown postgres "$OUT"
cleanup() { stop_temp_cluster; rm -rf "$OUT"; }
trap cleanup EXIT
fail() { echo "✗ $1"; exit 1; }

start_temp_cluster 25490
apply_schema "$ROOT" >/dev/null 2>&1
PORT=25490
run() { ${AS:-} "$@"; }
run "$PGBIN/pg_dump" -h "$CLUSTER/sock" -p "$PORT" -U postgres -d postgres --schema-only -f "$OUT/schema.sql"
run "$PGBIN/createdb" -h "$CLUSTER/sock" -p "$PORT" -U postgres restored
run psql -h "$CLUSTER/sock" -p "$PORT" -U postgres -d restored -X -q -v ON_ERROR_STOP=1 -f "$OUT/schema.sql" >"$OUT/restore.log" 2>&1 \
  || fail "the dump did not restore: $(tail -3 "$OUT/restore.log")"

DEFS="select 'constraint|' || c.conrelid::regclass || '|' || c.conname || '|' || pg_get_constraintdef(c.oid)
        from pg_constraint c join pg_class t on t.oid = c.conrelid join pg_namespace n on n.oid = t.relnamespace
       where n.nspname = 'private' and t.relname like 'shared\_rack%'
      union all
      select 'index|' || i.indrelid::regclass || '|' || x.relname || '|' || pg_get_indexdef(i.indexrelid)
        from pg_index i join pg_class x on x.oid = i.indexrelid join pg_class t on t.oid = i.indrelid
        join pg_namespace n on n.oid = t.relnamespace
       where n.nspname = 'private' and t.relname like 'shared\_rack%'
      order by 1"
for db in postgres restored; do
  psql -h "$CLUSTER/sock" -p "$PORT" -U postgres -d "$db" -X -qtA -c "$DEFS" >"$OUT/$db.txt"
done
n=$(wc -l <"$OUT/postgres.txt" | tr -d ' ')
[ "$n" -ge 40 ] || fail "only $n constraints and indexes were found: the check would prove nothing"
if ! diff "$OUT/postgres.txt" "$OUT/restored.txt" >"$OUT/diff.txt"; then
  echo "✗ these read differently after a dump and a restore (write them in the form the restore gives):"
  cat "$OUT/diff.txt"
  exit 1
fi
echo "• $n constraints and indexes of the shared-rack tables read the same after a dump and a restore"

# THE ROLLBACK IN 0066'S HEADER, as written: on a third database, every migration before 0066, the schema dumped; then
# 0066, then the header's statements (without the pg_cron line: there is no pg_cron here), and the schema must be
# exactly what it was; then 0066 again, which must apply.
M66="$(ls "$ROOT"/supabase/migrations/*_shared_racks.sql)"
run "$PGBIN/createdb" -h "$CLUSTER/sock" -p "$PORT" -U postgres rb
RB=(psql -h "$CLUSTER/sock" -p "$PORT" -U postgres -d rb -X -q -v ON_ERROR_STOP=1)
# (the roles are the cluster's and exist already: the shim without them)
grep -v '^create role ' "$ROOT/supabase/tests/shim.sql" | "${RB[@]}" >/dev/null 2>&1 || fail "shim did not apply"
for f in "$ROOT"/supabase/migrations/*.sql; do
  [ "$f" = "$M66" ] && break
  "${RB[@]}" -f "$f" >/dev/null 2>&1 || fail "$(basename "$f") did not apply"
done
schema() {   # (without the random \restrict token that pg_dump writes into each dump)
  run "$PGBIN/pg_dump" -h "$CLUSTER/sock" -p "$PORT" -U postgres -d rb --schema-only \
    | grep -v '^--' | grep -v '^$' | grep -Ev '^\\(un)?restrict ' | sort
}
schema >"$OUT/pre.txt"
"${RB[@]}" -f "$M66" >/dev/null 2>&1 || fail "0066 did not apply"
sed -n '/^-- Rollback/,/^-- The ordinary way back/p' "$M66" | sed '1d;$d' | sed 's/^-- //; s/^  *//' \
  | grep -v 'cron.unschedule' >"$OUT/rollback.sql"
[ "$(grep -c '^drop function' "$OUT/rollback.sql")" -ge 60 ] || fail "the header's rollback has too few statements"
"${RB[@]}" -f "$OUT/rollback.sql" >"$OUT/rollback.log" 2>&1 || fail "the header's rollback failed: $(grep ERROR "$OUT/rollback.log" | head -3)"
schema >"$OUT/post.txt"
if ! diff "$OUT/pre.txt" "$OUT/post.txt" >"$OUT/rb-diff.txt"; then
  echo "✗ after the header's rollback the schema differs from the one before 0066:"; head -20 "$OUT/rb-diff.txt"; exit 1
fi
"${RB[@]}" -f "$M66" >/dev/null 2>&1 || fail "0066 did not apply again after the rollback"
echo "• the rollback in 0066's header leaves the schema exactly as before 0066, and 0066 applies again"
