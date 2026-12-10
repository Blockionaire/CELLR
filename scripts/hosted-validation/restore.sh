#!/usr/bin/env bash
# Step 6 · the restore scenario ON THE HOSTED PROJECT: scripts/db-restore-privacy-replay.sh, mirrored with the hosted
# project as the RESTORED target and a database in this runner as the OLD project (docs/BACKUP-RECOVERY.md §7, §7.6).
#   (a) the restore point: a pg_dump of the hosted data (every public and private table, the accounts, the stored
#       files' rows) and a Storage backup (scripts/storage-backup);
#   (b) after it, on hosted, through the app's doors: an account deleted, a photo and an avatar deleted, a label
#       picture replaced, departures (left, removed by the operator, left and came back), an erasure executed, an
#       erasure refused, an access request whose extension expired, a consent withdrawn; the pilot's data kept;
#   (c) hosted snapshotted into the OLD database here (pg_dump, pg_restore), proven complete for what the replay reads;
#   (d) hosted reset to the restore point: every stored file deleted through the Storage API (a new project has no
#       bytes), then the restore point's data loaded in one transaction (triggers off, as a restore loads data);
#   (e) the replay: dry run (counts), --apply, a second dry run (zeros);
#   (h) --apply again: nothing changes (idempotent);
#   (i) reset again, --apply killed mid-transaction, nothing half-done, --apply again: the same end state;
#   (f) Storage restored with --only-rows-at-target: dry run, then --execute --fill-missing;
#   (g) nothing deleted came back, the kept data is intact, the refused and expired requests were not applied;
#   (j) without the old project the replay refuses, and changes nothing.
# Counts, hashes, durations and PASS/FAIL only.
set -euo pipefail
# shellcheck source=lib.sh
source "$(dirname "$0")/lib.sh"
hv_guard
STEP=restore
PGBIN="${PGBIN:-/usr/lib/postgresql/17/bin}"
SUPABASE="$HV_ROOT/node_modules/.bin/supabase"
W="$HV_WORK/restore"
rm -rf "$W" && (umask 077 && mkdir -p "$W")
scenario() { node "$HV_DIR/scenario.mjs" "$@"; }
REPLAY="$HV_ROOT/scripts/restore-privacy-replay.sh"
REF_LABEL="$HV_REF"
[ "$HV_REF" = local ] && REF_LABEL=localhvhostedstack01

# ---- the OLD project's database (a Postgres of its own, here) and the file vault (a second Supabase stack, here) ------
# shellcheck source=../lib/temp-cluster.sh
source "$HV_ROOT/scripts/lib/temp-cluster.sh"
VAULT="$W/vault"
env_of() { (cd "$1" && "$SUPABASE" status -o env 2>/dev/null) | sed -n "s/^$2=\"\{0,1\}\([^\"]*\)\"\{0,1\}$/\1/p"; }
cleanup() {
  stop_temp_cluster
  if [ -d "$VAULT/supabase" ]; then (cd "$VAULT" && "$SUPABASE" stop --no-backup >/dev/null 2>&1) || true; fi
}
trap cleanup EXIT
start_temp_cluster 25481 || die "the OLD database did not start"
OLD_URL="postgresql://postgres@127.0.0.1:25481/postgres?sslmode=disable"
# The Storage tool never restores into the project a backup was taken from (src/restore.ts): the restore point's
# files go through a local stack, the vault, as a backup of the OLD project goes into a NEW one in a real recovery.
mkdir -p "$VAULT"
(cd "$VAULT" && "$SUPABASE" init --force >/dev/null 2>&1)
sed -i -E 's/^project_id = .*/project_id = "cellr-hv-vault"/; s/(port[[:space:]]*=[[:space:]]*)54([0-9]{3})\b/\126\2/; s/(inspector_port[[:space:]]*=[[:space:]]*)8083/\18093/' \
  "$VAULT/supabase/config.toml"
(cd "$VAULT" && "$SUPABASE" start -x realtime,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor \
  >"$W/vault.log" 2>&1) &
VAULT_PID=$!

# ---- (a) the restore point -----------------------------------------------------------------------------------------
t="$(now_ms)"
"$PGBIN/pg_dump" "$HV_DB_URL" -Fc --data-only --no-owner --no-acl \
  -t 'public.*' -t 'private.*' -t auth.users -t auth.identities -t storage.objects \
  -T public.__validation_tmp_marker -f "$W/restore-point.dump" 2>"$W/pg_dump.err" \
  || { grep -m3 -E 'error' "$W/pg_dump.err"; die "pg_dump of the restore point failed"; }
"$PGBIN/pg_restore" -l "$W/restore-point.dump" >"$W/toc"
grep -E ' TABLE DATA storage objects ' "$W/toc" >"$W/toc-storage"
grep -vE ' TABLE DATA storage objects ' "$W/toc" >"$W/toc-main"
mapfile -t RP_TABLES < <(awk '$4 == "TABLE" && $5 == "DATA" && !($6 == "storage" && $7 == "objects") { printf "\"%s\".\"%s\"\n", $6, $7 }' "$W/toc")
"$PGBIN/pg_restore" -L "$W/toc-main" -f "$W/rp-main.sql" "$W/restore-point.dump"
"$PGBIN/pg_restore" -L "$W/toc-storage" -f "$W/rp-storage.sql" "$W/restore-point.dump"
record "$STEP" "(a) database restore point (pg_dump)" INFO \
  "${#RP_TABLES[@]} tables + storage.objects, $(stat -c %s "$W/restore-point.dump") bytes, $((($(now_ms) - t) / 1000)) s"
t="$(now_ms)"
out="$(CELLR_BACKUP_SERVICE_KEY="$HV_SERVICE_KEY" pnpm -s --dir "$HV_ROOT" storage-backup backup --url "$HV_API_URL" \
  --project-ref "$REF_LABEL" --out "$W/storage-1" 2>&1)" || { tail -5 <<<"$out"; die "the Storage backup failed"; }
B1="$(ls -d "$W"/storage-1/20*Z | head -1)"
check "$STEP" "(a) Storage backup of the restore point is VERIFIED (storage-backup)" "$(ok [ "$(cat "$B1/STATUS")" = VERIFIED ])" \
  "$(jq '.totals.objects' "$B1/manifest.json") files, $((($(now_ms) - t) / 1000)) s"
scenario baseline
K0="$(scenario kept)"
E0="$(hdb -v email="$(hv_email 1)" -f "$HV_DIR/export-hash.sql")"

# ---- (b) after the restore point, on hosted ---------------------------------------------------------------------------
scenario after

# ---- (c) the OLD project: hosted as it is now, in a database here -------------------------------------------------
t="$(now_ms)"
OLD_TABLES=(auth.users public.households storage.objects public.bottle_images private.shared_rack_members
  private.shared_rack_privacy_requests private.shared_rack_events private.shared_rack_invitations)
count_all() { # one line of counts, in the order of OLD_TABLES
  local q="select concat_ws(' '" t
  for t in "${OLD_TABLES[@]}"; do q+=", (select count(*) from $t)"; done
  psql "$1" -X -q -At -v ON_ERROR_STOP=1 -c "$q)"
}
schema_path=full
if ! "$PGBIN/pg_dump" "$HV_DB_URL" -Fc --schema-only --section=pre-data --no-owner --no-acl \
  -n public -n private -n auth -n storage -f "$W/old-schema.dump" 2>"$W/old-schema.err"; then
  # a hosted postgres that may not lock every table of auth/storage: the app's schemas, the two platform tables and
  # stubs of the auth functions their defaults name
  schema_path="split"
  "$PGBIN/pg_dump" "$HV_DB_URL" -Fc --schema-only --section=pre-data --no-owner --no-acl -n public -n private \
    -f "$W/old-schema.dump" 2>"$W/old-schema.err" || die "pg_dump of the app's schema failed"
  "$PGBIN/pg_dump" "$HV_DB_URL" -Fc --schema-only --section=pre-data --no-owner --no-acl -t auth.users -t storage.objects \
    -f "$W/old-schema-platform.dump" 2>>"$W/old-schema.err" || die "pg_dump of auth.users / storage.objects failed"
fi
data_args=()
for t in "${OLD_TABLES[@]}"; do data_args+=(-t "$t"); done
"$PGBIN/pg_dump" "$HV_DB_URL" -Fc --data-only --no-owner --no-acl "${data_args[@]}" -f "$W/old-data.dump" \
  2>"$W/old-data.err" || die "pg_dump of the old project's data failed"
want="$(count_all "$HV_DB_URL")"
if [ "$schema_path" = split ]; then
  psql "$OLD_URL" -X -q -v ON_ERROR_STOP=1 -c "create schema auth; create schema storage;
    create function auth.uid() returns uuid language sql as 'select null::uuid';
    create function auth.role() returns text language sql as 'select null::text';
    create function auth.jwt() returns jsonb language sql as 'select null::jsonb';" >/dev/null
  "$PGBIN/pg_restore" --no-owner --no-acl -d "$OLD_URL" "$W/old-schema-platform.dump" 2>"$W/old-restore.err" || true
fi
"$PGBIN/pg_restore" --no-owner --no-acl -d "$OLD_URL" "$W/old-schema.dump" 2>>"$W/old-restore.err" || true
"$PGBIN/pg_restore" --no-owner --no-acl --data-only -d "$OLD_URL" "$W/old-data.dump" 2>>"$W/old-restore.err" || true
got="$(count_all "$OLD_URL" 2>/dev/null || echo none)"
check "$STEP" "(c) OLD project snapshotted here (pg_dump + pg_restore), every table the replay reads complete" \
  "$(ok [ "$want" = "$got" ])" "schema $schema_path; rows $got; $(grep -c 'error:' "$W/old-restore.err" || true) restore error(s) on objects the replay does not read; $((($(now_ms) - t) / 1000)) s"
[ "$want" = "$got" ] || die "the OLD snapshot is incomplete: nothing below would prove anything"

# ---- (d) hosted back to the restore point ------------------------------------------------------------------------------
reset_to_restore_point() {
  local t0
  t0="$(now_ms)"
  scenario purge-storage
  {
    echo "\\set ON_ERROR_STOP 1"
    echo "begin;"
    echo "set local session_replication_role = replica;"
    printf 'delete from %s;\n' "${RP_TABLES[@]}"
    echo "\\i $W/rp-main.sql"
    echo "set local session_replication_role = origin;"
    echo "set local storage.allow_delete_query = 'true';"
    echo "delete from storage.objects;"
    echo "\\i $W/rp-storage.sql"
    echo "commit;"
  } >"$W/reset.sql"
  hdb -f "$W/reset.sql" >/dev/null 2>"$W/reset.err" || { grep -m5 -E 'ERROR' "$W/reset.err"; die "the reset failed"; }
  record "$STEP" "(d) hosted reset to the restore point (data reloaded in one transaction)" INFO "$((($(now_ms) - t0) / 1000)) s"
}
reset_to_restore_point
F0="$(scenario fingerprint)"
u4="$(hdb -c "select count(*) from auth.users where email = '$(hv_email 4)'")"
check "$STEP" "(d) the restore brought back what was removed after the restore point (else this proves nothing)" \
  "$(ok [ "$u4" = 1 ] && [ "$E0" = "$(hdb -v email="$(hv_email 1)" -f "$HV_DIR/export-hash.sql")" ])"

# ---- (e) the replay ------------------------------------------------------------------------------------------------
export REPLAY_OLD_DB_URL="$OLD_URL" REPLAY_RESTORED_DB_URL="$HV_DB_URL"
replay() { bash "$REPLAY" "$@" 2>&1; }
t="$(now_ms)"
dry1="$(replay)" || { echo "$dry1"; die "the dry run failed"; }
sed 's/^/    /' <<<"$dry1"
missing=0
for want_line in "1a accounts to delete again: 1" "1b households that go with them: 1" "2 privacy requests to take further: 3" \
  "3a rack departures to replay: 2" "3b left and joined again after the restore point: 1" \
  "4a stored files (rows) the old project no longer has: 6" "4b bottle photos (rows) the old project no longer has: 2" \
  "4c pictures that name a file the old project no longer has: 2"; do
  grep -qxF "$want_line" <<<"$dry1" || { echo "  expected: $want_line"; missing=$((missing + 1)); }
done
check "$STEP" "(e) dry run: the eight counts the scenario expects" "$(ok [ "$missing" = 0 ])" "$((($(now_ms) - t) / 1000)) s"
check "$STEP" "(e) dry run: no id, address or name printed" "$(ok bash -c '! grep -qE "[0-9a-f]{8}-[0-9a-f]{4}-|@|HV Person" <<<"$1"' _ "$dry1")"
check "$STEP" "(e) dry run changed nothing" "$(ok [ "$(scenario fingerprint)" = "$F0" ])"
t="$(now_ms)"
applied="$(replay --apply)" || { echo "$applied"; die "the replay failed"; }
sed 's/^/    /' <<<"$applied"
check "$STEP" "(e) --apply committed, one transaction" "$(ok grep -qxF -- "-- committed" <<<"$applied")" "$((($(now_ms) - t) / 1000)) s"
check "$STEP" "(e) the expired extension is left to the operator, not forced" \
  "$(ok grep -qxF "requests the register refused to take further (do them by hand from the correspondence): 1" <<<"$applied")"
dry2="$(replay)" || die "the second dry run failed"
check "$STEP" "(e) a second dry run shows zeros (but the one request left to the operator)" \
  "$(ok [ "$(grep -cE ': 0$' <<<"$dry2")" = 7 ] && grep -qxF "2 privacy requests to take further: 1" <<<"$dry2")"
F1="$(scenario fingerprint)"

# ---- (h) idempotent ----------------------------------------------------------------------------------------------------
again="$(replay --apply)" || die "the replay run twice failed"
check "$STEP" "(h) the replay run twice: the second changes nothing" \
  "$(ok [ "$(scenario fingerprint)" = "$F1" ] && grep -qxF -- "-- committed" <<<"$again")"

# ---- (i) interrupted: killed in the middle of --apply, then run again --------------------------------------------------
reset_to_restore_point
check "$STEP" "(i) a second reset gives the same restore point" "$(ok [ "$(scenario fingerprint)" = "$F0" ])"
# Deterministic, not a race: a blocker session holds a SHARE lock on public.households, so the replay, once it has
# deleted the stored files' rows (its first write), waits on its household deletion. It is terminated right there.
hdb >/dev/null 2>&1 <<'SQL' &
set application_name = 'hv-blocker';
begin;
lock table public.households in share mode;
select pg_sleep(300);
commit;
SQL
blocker_pid=$!
for _ in $(seq 1 100); do
  [ "$(hdb -c "select count(*) from pg_stat_activity where application_name = 'hv-blocker' and wait_event = 'PgSleep'")" = 1 ] && break
  sleep 0.2
done
setsid bash "$REPLAY" --apply >"$W/killed.out" 2>&1 &
replay_pid=$!
caught="$(hdb 2>&1 <<'SQL' || true
do $$
declare p int; t0 timestamptz := clock_timestamp();
begin
  loop
    -- the replay's session: it holds the write lock of its storage deletion and waits for the households
    select l.pid into p from pg_locks l
     where l.relation = 'public.households'::regclass and not l.granted and l.pid <> pg_backend_pid()
       and exists (select 1 from pg_locks w where w.pid = l.pid and w.relation = 'storage.objects'::regclass
                    and w.mode = 'RowExclusiveLock' and w.granted);
    exit when p is not null or clock_timestamp() - t0 > interval '180 seconds';
    perform pg_sleep(0.05);
  end loop;
  if p is null then raise notice 'NOT-CAUGHT'; return; end if;
  perform pg_terminate_backend(p);
  raise notice 'KILLED';
end $$;
SQL
)"
hdb -c "select count(pg_terminate_backend(pid)) from pg_stat_activity where application_name = 'hv-blocker'" >/dev/null || true
wait "$blocker_pid" 2>/dev/null || true
kill -9 -- "-$replay_pid" 2>/dev/null || kill -9 "$replay_pid" 2>/dev/null || true
wait "$replay_pid" 2>/dev/null && killed_rc=0 || killed_rc=$?
check "$STEP" "(i) the replay was killed in the middle of --apply" \
  "$(ok bash -c 'grep -q KILLED <<<"$1" && [ "$2" != 0 ] && ! grep -qxF -- "-- committed" "$3"' _ "$caught" "$killed_rc" "$W/killed.out")"
check "$STEP" "(i) nothing of the killed run stayed: the state and the plan are the restore point's" \
  "$(ok [ "$(scenario fingerprint)" = "$F0" ] && [ "$(replay)" = "$dry1" ])"
rerun="$(replay --apply)" || die "the run after the kill failed"
check "$STEP" "(i) run again after the kill: the same end state as the uninterrupted run" \
  "$(ok [ "$(scenario fingerprint)" = "$F1" ] && grep -qxF -- "-- committed" <<<"$rerun")"

# ---- (f) Storage: only the files whose row is left ------------------------------------------------------------------
t="$(now_ms)"
wait "$VAULT_PID" || { tail -5 "$W/vault.log"; die "the vault stack did not start"; }
V_API="$(env_of "$VAULT" API_URL)"
V_KEY="$(env_of "$VAULT" SECRET_KEY)"
case "$V_API" in http://127.0.0.1:*) ;; *) die "the vault is not a local stack" ;; esac
sb() { pnpm -s --dir "$HV_ROOT" storage-backup "$@" 2>&1; }
out="$(CELLR_RESTORE_SERVICE_KEY="$V_KEY" sb restore "$B1" --url "$V_API" --project-ref localhvvaultstack001 --execute \
  --report-dir "$W/reports")" || { tail -8 <<<"$out"; die "restore point files into the vault failed"; }
out="$(CELLR_BACKUP_SERVICE_KEY="$V_KEY" sb backup --url "$V_API" --project-ref localhvvaultstack001 --out "$W/storage-2")" \
  || { tail -5 <<<"$out"; die "backup of the vault failed"; }
B2="$(ls -d "$W"/storage-2/20*Z | head -1)"
check "$STEP" "(f) the restore point's files through the vault (restore, backup), both VERIFIED" \
  "$(ok [ "$(cat "$B2/STATUS")" = VERIFIED ] && cmp -s <(jq -r '.objects[] | .sha256' "$B1/manifest.json" | sort) <(jq -r '.objects[] | .sha256' "$B2/manifest.json" | sort))" \
  "$(jq '.totals.objects' "$B2/manifest.json") files, same sha256 set"
CELLR_RESTORE_SERVICE_KEY="$HV_SERVICE_KEY" sb restore "$B2" --url "$HV_API_URL" --project-ref "$REF_LABEL" \
  --only-rows-at-target --report-dir "$W/reports" >/dev/null || true
rep="$(ls -td "$W"/reports/*--dry-run | head -1)/restore-report.json"
no_row="$(jq '[.items[] | select(.action == "no-row-at-target")] | length' "$rep")"
no_file="$(jq '[.items[] | select(.action == "metadata-only")] | length' "$rep")"
uploads="$(jq '[.items[] | select(.action == "upload" or .action == "conflict")] | length' "$rep")"
check "$STEP" "(f) dry run --only-rows-at-target: the deleted files have no row and are not restored; nothing is written" \
  "$(ok [ "$no_row" = 6 ] && [ "$uploads" = 0 ] && [ "$(jq '.execute' "$rep")" = false ])" \
  "$no_row without a row (not restored), $no_file rows without a file, $uploads to upload"
out="$(CELLR_RESTORE_SERVICE_KEY="$HV_SERVICE_KEY" sb restore "$B2" --url "$HV_API_URL" --project-ref "$REF_LABEL" \
  --execute --fill-missing --only-rows-at-target --report-dir "$W/reports")" && frc=0 || frc=$?
rep="$(ls -td "$W"/reports/*Z | head -1)/restore-report.json" # *Z: not the dry runs (*--dry-run)
check "$STEP" "(f) --execute --fill-missing --only-rows-at-target is VERIFIED" \
  "$(ok [ "$frc" = 0 ] && grep -q 'RESULT: VERIFIED' <<<"$out")" \
  "$(jq '.totals.filled' "$rep") filled, $(jq '.totals["skipped-no-row"]' "$rep") not restored (no row), $(jq '.roundTripVerified' "$rep") read back, $((($(now_ms) - t) / 1000)) s"

# ---- (g) what holds now --------------------------------------------------------------------------------------------
# Nothing deleted comes back: the comparison of scripts/db-restore-privacy-replay.sh step 6, against the OLD project.
psql "$OLD_URL" -X -q -v ON_ERROR_STOP=1 \
  -c "\\copy (select id, actor_id, actor_name, owner_id, owner_name, subject_id, subject_name, bottle_id, placement_id, occurred_at from private.shared_rack_events) to '$W/events.csv' csv" \
  -c "\\copy (select rack_id, user_id, status, joined_at, ended_at, ended_by, invited_by from private.shared_rack_members) to '$W/members.csv' csv" \
  -c "\\copy (select id, invited_by from private.shared_rack_invitations) to '$W/invitations.csv' csv" \
  -c "\\copy (select id from auth.users) to '$W/users.csv' csv" \
  -c "\\copy (select id from public.households) to '$W/households.csv' csv" \
  -c "\\copy (select bucket_id, name from storage.objects) to '$W/objects.csv' csv" \
  -c "\\copy (select id from public.bottle_images) to '$W/images.csv' csv" \
  -c "\\copy (select user_id, kind, status from private.shared_rack_privacy_requests) to '$W/requests.csv' csv"
v="$(hdb <<SQL
create temp table o_events (id uuid, actor_id uuid, actor_name text, owner_id uuid, owner_name text, subject_id uuid,
  subject_name text, bottle_id uuid, placement_id uuid, occurred_at timestamptz);
create temp table o_members (rack_id uuid, user_id uuid, status text, joined_at timestamptz, ended_at timestamptz, ended_by uuid, invited_by uuid);
create temp table o_invitations (id uuid, invited_by uuid);
create temp table o_users (id uuid); create temp table o_households (id uuid);
create temp table o_objects (bucket_id text, name text); create temp table o_images (id uuid);
create temp table o_requests (user_id uuid, kind text, status text);
\\copy o_events from '$W/events.csv' csv
\\copy o_members from '$W/members.csv' csv
\\copy o_invitations from '$W/invitations.csv' csv
\\copy o_users from '$W/users.csv' csv
\\copy o_households from '$W/households.csv' csv
\\copy o_objects from '$W/objects.csv' csv
\\copy o_images from '$W/images.csv' csv
\\copy o_requests from '$W/requests.csv' csv
select concat_ws(' ',
  (select count(*) from private.shared_rack_events e where not exists (select 1 from o_events o where o.id = e.id)
     and (e.actor_id is not null or e.owner_id is not null or e.subject_id is not null or e.actor_name is not null
          or e.owner_name is not null or e.subject_name is not null or e.bottle_id is not null)),
  (select count(*) from private.shared_rack_events e join o_events o on o.id = e.id
    where (o.actor_id is null and e.actor_id is not null) or (o.owner_id is null and e.owner_id is not null)
       or (o.subject_id is null and e.subject_id is not null) or (o.actor_name is null and e.actor_name is not null)
       or (o.owner_name is null and e.owner_name is not null) or (o.subject_name is null and e.subject_name is not null)
       or (o.bottle_id is null and e.bottle_id is not null) or (o.placement_id is null and e.placement_id is not null)
       or (o.occurred_at = date_trunc('day', o.occurred_at, 'UTC') and e.occurred_at <> date_trunc('day', e.occurred_at, 'UTC'))),
  (select count(*) from private.shared_rack_members m where not exists (select 1 from o_members o where (o.rack_id, o.user_id) = (m.rack_id, m.user_id))),
  (select count(*) from private.shared_rack_members m join o_members o on (o.rack_id, o.user_id) = (m.rack_id, m.user_id)
    where (m.status = 'active') <> (o.status = 'active')
       or (o.ended_by is null and m.ended_by is not null) or (o.invited_by is null and m.invited_by is not null)
       or (m.status <> 'active' and (m.joined_at <> date_trunc('day', m.joined_at, 'UTC') or m.ended_at <> date_trunc('day', m.ended_at, 'UTC')))),
  (select count(*) from private.shared_rack_invitations i where not exists (select 1 from o_invitations o where o.id = i.id)),
  (select count(*) from private.shared_rack_invitations i join o_invitations o on o.id = i.id where o.invited_by is null and i.invited_by is not null),
  (select count(*) from auth.users u where not exists (select 1 from o_users o where o.id = u.id)),
  (select count(*) from public.households h where not exists (select 1 from o_households o where o.id = h.id)),
  (select count(*) from storage.objects s where not exists (select 1 from o_objects o where (o.bucket_id, o.name) = (s.bucket_id, s.name))),
  (select count(*) from public.bottle_images i where not exists (select 1 from o_images o where o.id = i.id)),
  (select count(*) from public.bottle_images i
    where exists (select 1 from unnest(array[i.original_path, i.web_path, i.texture_path]) p(path)
                   where p.path is not null and not exists (select 1 from o_objects o where (o.bucket_id, o.name) = ('bottle-images', p.path)))),
  (select count(*) from public.profiles p where p.avatar_path is not null
     and not exists (select 1 from o_objects o where (o.bucket_id, o.name) = ('user-avatars', p.avatar_path))),
  (select count(*) from o_requests o where o.user_id in (select id from auth.users)
     and not exists (select 1 from private.shared_rack_privacy_requests q where (q.user_id, q.kind, q.status) = (o.user_id, o.kind, o.status))),
  (select count(*) from private.shared_rack_events e where e.occurred_at < now() - interval '36 months'
     and (e.actor_id is not null or e.owner_id is not null or e.subject_id is not null or e.bottle_id is not null
          or e.occurred_at <> date_trunc('day', e.occurred_at, 'UTC'))),
  (select count(*) from private.shared_rack_members m where m.status <> 'active' and m.ended_at < now() - interval '12 months'));
SQL
)"
check "$STEP" "(g) nothing deleted came back: every line, membership, invitation, account, household, file row and photo is in the old project and says no more" \
  "$(ok [ "$v" = "0 0 0 0 0 0 0 0 0 0 0 0 0 0 0" ])" "15 counts: $v"
scenario assert
scenario storage-check
check "$STEP" "(g) the data that must be kept is intact (pilot members' bottles, photos, files, profiles, rack, history)" \
  "$(ok [ "$(scenario kept)" = "$K0" ])" "${K0%% *} rows, md5 ${K0#* }"
check "$STEP" "(g) pilot member 1's export is the same as at the restore point (lines and sha256)" \
  "$(ok [ "$(hdb -v email="$(hv_email 1)" -f "$HV_DIR/export-hash.sql")" = "$E0" ])" "$E0"

# ---- (j) without the old project ---------------------------------------------------------------------------------------
F2="$(scenario fingerprint)"
o1="$(REPLAY_OLD_DB_URL='' bash "$REPLAY" --apply 2>&1)" && r1=0 || r1=$?
o2="$(REPLAY_OLD_DB_URL="postgresql://postgres@127.0.0.1:1/gone?sslmode=disable&connect_timeout=3" bash "$REPLAY" --apply 2>&1)" && r2=0 || r2=$?
o3="$(REPLAY_OLD_DB_URL="$HV_DB_URL" bash "$REPLAY" --apply 2>&1)" && r3=0 || r3=$?
record "$STEP" "(j) without REPLAY_OLD_DB_URL" INFO "exit $r1: $(grep -m1 -oE 'set REPLAY_OLD_DB_URL to the OLD project' <<<"$o1" || echo '?')"
record "$STEP" "(j) old project unreachable" INFO "exit $r2: $(grep -m1 -oE 'the old project could not be read' <<<"$o2" || echo '?')"
record "$STEP" "(j) old project = the restored one" INFO "exit $r3: $(grep -m1 -oE 'the old and the restored project are the same: refused' <<<"$o3" || echo '?')"
check "$STEP" "(j) without the old project the replay refuses every time and changes nothing (the environment stays closed)" \
  "$(ok [ "$r1" != 0 ] && [ "$r2" != 0 ] && [ "$r3" != 0 ] && [ "$(scenario fingerprint)" = "$F2" ] && [ "$F2" = "$F1" ])"
