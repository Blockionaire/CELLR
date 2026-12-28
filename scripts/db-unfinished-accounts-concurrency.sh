#!/usr/bin/env bash
# The purge of unfinished accounts, migration 0093, under real concurrency: the purge and something that starts on the
# same account at the same moment, in separate sessions that commit for real.
#
#   1. A row that points at the account's profile (a friend request to it) being added, held open: the purge does not
#      wait for it, counts the account busy and deletes nothing; once the request is in, the account is kept for it.
#   2. The purge first, held open after it deleted the account: the friend request meanwhile waits for it, then is
#      refused (the profile is gone), and nothing is left pointing at a deleted account.
#   3. Supabase Auth confirming the account's code at that moment (its auth.users row locked): busy, never deleted.
#   4. Two runs at once: the second does nothing and does not wait ({"running": true}).
#   5. A run cancelled by a statement timeout: undone whole (nothing deleted, no counts, the cursor unmoved), and the
#      check job fails once no run was recorded for 2 hours, rather than reading the old counts as a pass.
# As installed the purge is switched off; it is switched on first, as the runbook does. No deadlock may happen in any
# of them.
# Uses a throwaway Postgres like scripts/db-test.sh; never point it anywhere else.
#   bash scripts/db-unfinished-accounts-concurrency.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/temp-cluster.sh
source "$ROOT/scripts/lib/temp-cluster.sh"
# shellcheck source=lib/session-order.sh
source "$ROOT/scripts/lib/session-order.sh"
# the purge is for the owner only: the held session stays the superuser the cluster runs as
SESSION_ACTOR=as_owner
OUT="$(mktemp -d)"
cleanup() { stop_temp_cluster; rm -rf "$OUT"; }
trap cleanup EXIT
fail() { echo "✗ $1"; exit 1; }

su() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 -c "$1"; }
second() { PGAPPNAME=cellr_second psql "$PGURL" -X -qtA -c "begin; $1; commit;" 2>&1 | grep -v '^$' || true; }
exists_user() { su "select exists (select 1 from auth.users where id = test.uid($1))"; }
requests() { su "select count(*) from public.friendships"; }

start_temp_cluster 25495
apply_schema "$ROOT" >/dev/null 2>&1 || fail "the schema did not apply"
psql "$PGURL" -X -q -v ON_ERROR_STOP=1 -f "$ROOT/supabase/tests/_framework.sql" >/dev/null 2>&1
su "select test.mk_users(1)" >/dev/null
# An account as Supabase Auth makes it when someone asks for a code and never enters it, 8 days ago: the code sent
# as it was made, the ordinary role and audience, and the app metadata of an e-mail sign-up.
su "create function test.uf_make(n int) returns void language plpgsql as \$\$
    begin
      insert into auth.users (id, email, created_at, updated_at, confirmation_sent_at, raw_app_meta_data, role, aud)
      values (test.uid(n), 'uf' || n || '@unfinished.test', now() - interval '8 days', now() - interval '8 days',
              now() - interval '8 days', '{\"provider\": \"email\", \"providers\": [\"email\"]}',
              'authenticated', 'authenticated');
      insert into auth.identities (provider_id, user_id, identity_data, provider)
      values (test.uid(n)::text, test.uid(n), '{}', 'email');
    end \$\$;
    create function test.as_owner(n int) returns void language plpgsql as \$\$ begin end \$\$;
    grant execute on all functions in schema test to public" >/dev/null
# as installed the purge is switched off and does nothing; switched on as the runbook does (without pg_cron here)
[ "$(su "select private.unfinished_accounts_purge() ->> 'switched_off'")" = true ] || fail "the purge was not switched off as installed"
su "update private.unfinished_accounts_cursor set switched_on = now()" >/dev/null

# The purge's outcome in one line: running, or d<deleted> b<busy> k<kept> f<failed>.
PURGE="select coalesce(case when (r ->> 'running')::boolean then 'running' end, 'd' || (r ->> 'deleted') || ' b' || (r ->> 'busy') || ' k' || (r ->> 'kept') || ' f' || (r ->> 'failed'))
         from (select private.unfinished_accounts_purge() as r) x"
REQUEST_TO() { echo "insert into public.friendships (requester, addressee) values (test.uid(1), test.uid($1))"; }

# in_order FIRST SECOND: FIRST done but not committed, SECOND started (it may wait, or not), then both finish.
in_order() {
  gate_close
  held 1 "$1" >"$OUT/first" & local h=$!
  parked "$h"
  second "$2" >"$OUT/second" & local s=$!
  blocked_or_done "$s"
  gate_open
  wait "$h" "$s"
}

# 1. A friend request being added, then the purge
su "select test.uf_make(10)" >/dev/null
in_order "$(REQUEST_TO 10)" "$PURGE"
[ "$BLOCKED" = 0 ] || fail "the purge waited for a request being added"
[ "$(cat "$OUT/second")" = "d0 b1 k0 f0" ] || fail "the purge during a request answered: $(cat "$OUT/second")"
[ "$(exists_user 10)" = t ] && [ "$(requests)" = 1 ] || fail "a request during the purge: the account or the request went"
[ "$(su "$PURGE")" = "d0 b0 k1 f0" ] || fail "the next purge did not keep the account for its request"
[ "$(exists_user 10)" = t ] || fail "the next purge deleted the account with a request"
echo "• a friend request being added when the purge comes: busy, not waited for, and then the account is kept for it"

# 2. The purge, then a friend request
su "delete from public.friendships; delete from auth.users where id = test.uid(10); select test.uf_make(11)" >/dev/null
in_order "$PURGE" "$(REQUEST_TO 11)"
[ "$BLOCKED" = 1 ] || fail "a request during the purge did not wait for it"
[ "$(cat "$OUT/first")" = "d1 b0 k0 f0" ] || fail "the purge before a request answered: $(cat "$OUT/first")"
grep -q "foreign key" "$OUT/second" || fail "a request to an account being deleted was not refused: $(cat "$OUT/second")"
[ "$(exists_user 11)" = f ] && [ "$(requests)" = 0 ] || fail "the purge before a request left: account $(exists_user 11), requests $(requests)"
echo "• the purge first: a friend request meanwhile waits, then is refused, and nothing points at the deleted account"

# 3. Supabase Auth confirming the code, then the purge
su "select test.uf_make(12)" >/dev/null
in_order "update auth.users set email_confirmed_at = now(), last_sign_in_at = now() where id = test.uid(12)" "$PURGE"
[ "$BLOCKED" = 0 ] || fail "the purge waited for Auth"
[ "$(cat "$OUT/second")" = "d0 b1 k0 f0" ] || fail "the purge while Auth confirms answered: $(cat "$OUT/second")"
[ "$(exists_user 12)" = t ] || fail "the account confirmed at that moment was deleted"
[ "$(su "select private.unfinished_account_reason(test.uid(12))")" = confirmed ] || fail "the account was not confirmed after all"
echo "• a code confirmed at the moment of the purge: busy, not waited for, and the account stays"

# 4. Two runs at once
su "select test.uf_make(13)" >/dev/null
RUNS="$(su "select count(*) from private.unfinished_accounts_runs")"
in_order "$PURGE" "$PURGE"
[ "$BLOCKED" = 0 ] || fail "a second run waited for the first"
[ "$(cat "$OUT/first")" = "d1 b0 k0 f0" ] && [ "$(cat "$OUT/second")" = running ] \
  || fail "two runs at once answered: $(cat "$OUT/first") / $(cat "$OUT/second")"
[ "$(exists_user 13)" = f ] || fail "two runs at once did not delete the account"
[ "$(su "select count(*) from private.unfinished_accounts_runs")" = $((RUNS + 1)) ] || fail "two runs at once wrote other than one count"
echo "• two runs at once: the second does nothing and does not wait"

# 5. A run cancelled by a statement timeout: undone whole, no counts written, and the check job notices
su "select test.uf_make(14)" >/dev/null
RUNS="$(su "select count(*) from private.unfinished_accounts_runs")"
CURSOR="$(su "select coalesce(after_created::text, '-') from private.unfinished_accounts_cursor")"
# the counts table held: the run gets through its accounts and then waits to write its counts, until its timeout
# (1 s, under the purge's own lock timeout of 2 s); the hold is let go only after the run has ended
gate_close
held 1 "lock table private.unfinished_accounts_runs in share mode" >"$OUT/first" & H=$!
parked "$H"
second "set local statement_timeout = '1s'; $PURGE" >"$OUT/second"
gate_open
wait "$H"
grep -q "statement timeout" "$OUT/second" || fail "the run was not cancelled by its statement timeout: $(cat "$OUT/second")"
[ "$(exists_user 14)" = t ] || fail "a cancelled run deleted an account all the same"
[ "$(su "select count(*) from private.unfinished_accounts_runs")" = "$RUNS" ] || fail "a cancelled run wrote counts"
[ "$(su "select coalesce(after_created::text, '-') from private.unfinished_accounts_cursor")" = "$CURSOR" ] \
  || fail "a cancelled run moved the cursor"
# two hours on, without a recorded run: the check job fails instead of reading the old counts as a pass
su "update private.unfinished_accounts_runs set ran_at = ran_at - interval '3 hours';
    update private.unfinished_accounts_cursor set switched_on = switched_on - interval '3 hours'" >/dev/null
CHECK="$(psql "$PGURL" -X -qtA -c "select private.unfinished_accounts_check()" 2>&1 || true)"
echo "$CHECK" | grep -q "unfinished_accounts_stale: no run recorded in the last 2 hours" \
  || fail "the check job after a cancelled run answered: $CHECK"
[ "$(su "$PURGE")" = "d1 b0 k0 f0" ] || fail "the run after a cancelled one did not delete the account"
su "select private.unfinished_accounts_check()" >/dev/null || fail "the check job did not pass after a recorded run"
echo "• a run cancelled by a statement timeout: nothing deleted, no counts, and the check job fails until a run is recorded"

echo "✓ the purge of unfinished accounts under concurrency (0093)"
