#!/usr/bin/env bash
# The platform AI budget under real concurrency, on a throwaway Postgres like scripts/db-test.sh.
#   bash scripts/db-budget-concurrency.sh
# 1. 20 separate sessions ask for a hold at the same moment; the daily limit has room for exactly 7. Passes when exactly
#    7 holds are granted (no overspend, no lost room).
# 2. One session settles calls, one after the other, as the server does (usage written, then the hold given back, each
#    committed on its own) while another keeps asking for room. At every moment the limit is used up exactly, so not one
#    request may be granted. The function from before 0092 read the usage and the holds in two statements and could miss
#    a call that was settled in between; how often it does here is printed first, to show that the test can see it.
# 3. As 1, for one person (0092): 20 of their own calls at once, with room for exactly 7, partly in their start.
# 4. As 2, while accounts are deleted between a call's usage and its hold given back: at every moment the limit is used up,
#    by a hold, by usage, or by what a deleted account had used.
# 5. Two sessions delete accounts at the same moment, over and over, each with usage of the same forty tasks written in the
#    opposite order. They add to the same forty amounts: neither may wait for the other in a circle, and nothing is lost.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# shellcheck source=lib/temp-cluster.sh
source "$ROOT/scripts/lib/temp-cluster.sh"
OUT="$(mktemp -d)"
cleanup() { stop_temp_cluster; rm -rf "$OUT"; }
trap cleanup EXIT
start_temp_cluster 25497
apply_schema "$ROOT"
for i in $(seq 1 20); do
  psql "$PGURL" -X -qtA -c "select public.ai_budget_hold('sommelier_chat', 1000, 7000, null) is not null" >"$OUT/$i" &
done
wait
granted=$(cat "$OUT"/* | grep -c '^t$' || true)
held=$(psql "$PGURL" -X -qtA -c "select coalesce(sum(estimate_usd_micro), 0) from public.ai_budget_holds")
echo "• granted $granted of 20 (room for 7), held ${held} micro-USD"
[ "$granted" = 7 ] && [ "$held" = 7000 ] || exit 1

sql() { psql "$PGURL" -X -qtA -v ON_ERROR_STOP=1 "$@"; }
U=aaaaaaaa-0000-0000-0000-0000000000b1
sql -c "insert into auth.users (id, email) values ('$U', 'budget-race@example.test')"

# ---- 3. one person, many calls at once -----------------------------------------------------------------------------
# a start of 5000 and then a day of 2000, by calls of 1000; no limit on the total
sql -c "delete from public.ai_budget_holds"
rm -f "$OUT"/*
for i in $(seq 1 20); do
  sql -c "select public.ai_budget_hold_for('sommelier_chat', 1000, null, null, '$U', 2000, null, 5000) ->> 'hold' is not null" >"$OUT/$i" &
done
wait
granted=$(cat "$OUT"/* | grep -c '^t$' || true)
held=$(sql -c "select coalesce(sum(estimate_usd_micro), 0) from public.ai_budget_holds where user_id = '$U'")
echo "• one person: granted $granted of 20 (room for 7), held ${held} micro-USD"
[ "$granted" = 7 ] && [ "$held" = 7000 ] || exit 1
rm -f "$OUT"/*

# ---- 2. settling while checking ------------------------------------------------------------------------------------
# The function as 0017 made it, under another name.
sed -n '/^create function public.ai_budget_hold(/,/^end \$\$;/p' "$ROOT"/supabase/migrations/*000017_*.sql |
  sed '1s/ai_budget_hold/ai_budget_hold_before/' >"$OUT/before.sql"
grep -q 'function public.ai_budget_hold_before(' "$OUT/before.sql"
sql -f "$OUT/before.sql"
# Many rows of this month that cost nothing: reading the usage then takes long enough for a call to be settled meanwhile.
sql -c "insert into public.ai_usage (user_id, task, model, status, cost_usd_micro)
      select '$U', 'wine_insight', 'm', 'ok', 0 from generate_series(1, 150000)" \
  -c "analyze public.ai_usage"

# At every commit at least 1000 is used: the hold, or the usage, or both. Then the next hold, and only then the usage of
# the last call is made free again.
settle() {
  sql <<SQL
do \$\$
declare h uuid; u bigint; stop_at timestamptz := clock_timestamp() + interval '9 seconds'; n int := 0;
begin
  while clock_timestamp() < stop_at loop
    select id into h from public.ai_budget_holds where task = 'settled' limit 1;
    insert into public.ai_usage (user_id, task, model, status, cost_usd_micro)
      values ('$U', 'settled', 'm', 'ok', 1000) returning id into u;
    commit;
    delete from public.ai_budget_holds where id = h;
    commit;
    insert into public.ai_budget_holds (task, estimate_usd_micro) values ('settled', 1000);
    commit;
    update public.ai_usage set cost_usd_micro = 0 where id = u;
    commit;
    n := n + 1;
  end loop;
  raise notice 'settled % calls', n;
end \$\$;
SQL
}
# The same, and the account is deleted before the hold is given back: at every commit at least 1000 is used, by the hold,
# by the usage or by the sum of deleted accounts. That sum is made empty again only when the next account holds its 1000.
settle_and_leave() {
  sql <<SQL
do \$\$
declare h uuid; who uuid; stop_at timestamptz := clock_timestamp() + interval '9 seconds'; n int := 0;
begin
  while clock_timestamp() < stop_at loop
    who := gen_random_uuid();
    insert into auth.users (id, email) values (who, who || '@example.test');
    insert into public.ai_budget_holds (task, estimate_usd_micro, user_id) values ('settled', 1000, who) returning id into h;
    commit;
    delete from private.ai_spend_deleted;
    delete from public.ai_budget_holds where task = 'settled' and id <> h;
    commit;
    insert into public.ai_usage (user_id, task, model, status, cost_usd_micro) values (who, 'settled', 'm', 'ok', 1000);
    commit;
    delete from auth.users where id = who;
    commit;
    delete from public.ai_budget_holds where id = h;
    commit;
    n := n + 1;
  end loop;
  raise notice 'settled % calls', n;
end \$\$;
SQL
}
# Asks for the least there is, for a while; prints "<asked> <granted>".
ask() {
  sql <<SQL
create temp table seen (asked int, granted int);
do \$\$
declare r uuid; stop_at timestamptz := clock_timestamp() + interval '7 seconds'; a int := 0; g int := 0;
begin
  while clock_timestamp() < stop_at loop
    r := public.$1('asked', 1, null, 1000);
    a := a + 1;
    if r is not null then g := g + 1; delete from public.ai_budget_holds where id = r; end if;
    commit;
  end loop;
  insert into seen values (a, g);
end \$\$;
select asked || ' ' || granted from seen;
SQL
}
for f in ai_budget_hold_before ai_budget_hold; do
  sql -c "delete from public.ai_budget_holds" -c "insert into public.ai_budget_holds (task, estimate_usd_micro) values ('settled', 1000)"
  settle 2>"$OUT/settled" & settling=$!
  sleep 1
  read -r asked wrongly < <(ask "$f")
  wait "$settling"
  echo "• $f: asked $asked times while $(grep -o 'settled [0-9]* calls' "$OUT/settled"), granted $wrongly (must be 0 from 0092 on)"
done
# the last of the two is the function as it is now
[ "$asked" -ge 20 ] && [ "$wrongly" = 0 ] || exit 1

# ---- 4. accounts deleted while their calls are settled -------------------------------------------------------------
sql -c "delete from public.ai_budget_holds" -c "delete from public.ai_usage where task = 'settled'" \
  -c "delete from private.ai_spend_deleted" \
  -c "insert into public.ai_budget_holds (task, estimate_usd_micro) values ('settled', 1000)"
settle_and_leave 2>"$OUT/settled" & settling=$!
sleep 1
read -r asked wrongly < <(ask ai_budget_hold)
wait "$settling"
echo "• accounts deleted: asked $asked times while $(grep -o 'settled [0-9]* calls' "$OUT/settled"), granted $wrongly (must be 0)"
[ "$asked" -ge 20 ] && [ "$wrongly" = 0 ] || exit 1

# ---- 5. two accounts deleted at once -------------------------------------------------------------------------------
sql -c "delete from private.ai_spend_deleted"
leave() {
  sql <<SQL
do \$\$
declare who uuid; stop_at timestamptz := clock_timestamp() + interval '4 seconds'; n int := 0;
begin
  while clock_timestamp() < stop_at loop
    who := gen_random_uuid();
    insert into auth.users (id, email) values (who, who || '@example.test');
    insert into public.ai_usage (user_id, task, model, status, cost_usd_micro)
      select who, 'task_' || i, 'm', 'ok', 1 from generate_series(1, 40) i order by i $1;
    commit;
    delete from auth.users where id = who;
    commit;
    n := n + 1;
  end loop;
  raise notice 'left %', n;
end \$\$;
SQL
}
leave asc 2>"$OUT/left1" & one=$!
leave desc 2>"$OUT/left2" & two=$!
circle=0
wait "$one" || circle=1
wait "$two" || circle=1
[ "$circle" = 0 ] || { cat "$OUT/left1" "$OUT/left2"; exit 1; }
left=$(cat "$OUT/left1" "$OUT/left2" | grep -o 'left [0-9]*' | awk '{ n += $2 } END { print n + 0 }')
kept=$(sql -c "select coalesce(sum(usd_micro), 0) from private.ai_spend_deleted")
echo "• two at once: $left accounts deleted, kept $kept micro-USD (must be 40 each)"
[ "$left" -ge 20 ] && [ "$kept" = $((left * 40)) ]
